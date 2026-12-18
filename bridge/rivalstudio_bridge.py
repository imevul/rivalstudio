#!/usr/bin/env python3
"""RivalStudio bridge: a JSON interface on top of the rivalcfg Python API.

This file is the only place where RivalStudio knows anything about rivalcfg.
It must run in the same Python interpreter rivalcfg is installed in.

Usage::

    rivalstudio_bridge.py serve                 # newline-delimited JSON on stdin/stdout
    rivalstudio_bridge.py call METHOD [PARAMS]  # one request, one JSON response

Every device operation goes through rivalcfg; nothing here writes HID reports
itself. Values travel in a "canonical" JSON form (hex colours, lists of DPI,
a button map...) and are turned into rivalcfg's own command-line syntax here,
validated by rivalcfg's own argument parser, and applied with the same setter
calls ``rivalcfg`` itself makes. So an apply from the GUI sends exactly what
the equivalent ``rivalcfg ...`` command would.

Environment:

* ``RIVALCFG_DRY``     rivalcfg swaps in a fake device: nothing reaches a mouse.
* ``RIVALSTUDIO_DEMO`` comma separated ``vid:pid`` list reported as plugged in
                       when running dry (demo mode, tests).
"""

import argparse
import json
import os
import platform
import re
import sys
import threading
import time
import traceback

PROTOCOL_VERSION = 1
BRIDGE_VERSION = "0.1.0"
SCAN_INTERVAL_SECONDS = 1.5
MAX_GRADIENT_STOPS = 14

# A fake device needs no pacing between commands. Only ever relaxed when the
# whole process runs dry; real mice can hang if commands arrive too fast.
if "RIVALCFG_DRY" in os.environ:
    os.environ.setdefault("RIVALCFG_DEBUG_NO_COMMAND_DELAY", "1")

_IMPORT_ERROR = None
try:
    import rivalcfg
    from rivalcfg import cli as rivalcfg_cli
    from rivalcfg import color_helpers, devices, handlers, helpers
    from rivalcfg import mouse as rivalcfg_mouse
    from rivalcfg import mouse_settings, udev, usbhid
    from rivalcfg.handlers.buttons import buttons as buttons_handler
    from rivalcfg.handlers.buttons import layout_multimedia, layout_qwerty
    from rivalcfg.version import VERSION as RIVALCFG_VERSION
except Exception as error:  # pragma: no cover - depends on the host install
    _IMPORT_ERROR = error


class BridgeError(Exception):
    """An error with a stable code the UI can react to."""

    def __init__(self, code, message, hint=None):
        super().__init__(message)
        self.code = code
        self.message = message
        self.hint = hint

    def to_json(self):
        payload = {"code": self.code, "message": self.message}
        if self.hint:
            payload["hint"] = self.hint
        return payload


# --------------------------------------------------------------------------
# Small helpers
# --------------------------------------------------------------------------

_HEX_COLOR = re.compile(r"^#[0-9a-f]{6}$")
_ALNUM = re.compile(r"^[a-z0-9]+$")


def _is_dry():
    return "RIVALCFG_DRY" in os.environ


def _hex(rgb):
    return "#%02x%02x%02x" % (int(rgb[0]), int(rgb[1]), int(rgb[2]))


def _device_id(vendor_id, product_id):
    return "%04x:%04x" % (vendor_id, product_id)


def _parse_device_id(text):
    try:
        vendor, product = str(text).strip().split(":")
        return int(vendor, 16), int(product, 16)
    except Exception:
        raise BridgeError("INVALID_PARAMS", "Not a device id: %r (expected vid:pid)" % (text,))


def _device_key(params):
    if not isinstance(params, dict) or "device" not in params:
        raise BridgeError("INVALID_PARAMS", "Missing 'device' (vid:pid)")
    return _parse_device_id(params["device"])


def _get_profile(vendor_id, product_id):
    try:
        return devices.get_profile(vendor_id, product_id)
    except devices.UnsupportedDevice:
        raise BridgeError(
            "UNSUPPORTED_DEVICE",
            "rivalcfg %s does not support device %s"
            % (RIVALCFG_VERSION, _device_id(vendor_id, product_id)),
        )


_FAMILIES = None


def _families():
    """Map (vid, pid) -> the rivalcfg device module it comes from."""
    global _FAMILIES
    if _FAMILIES is None:
        result = {}
        for name in dir(devices):
            profile = getattr(getattr(devices, name), "profile", None)
            if not isinstance(profile, dict) or "models" not in profile:
                continue
            for model in profile["models"]:
                result[(model["vendor_id"], model["product_id"])] = {
                    "family": name,
                    "familyName": profile.get("name") or name,
                }
        _FAMILIES = result
    return _FAMILIES


def _device_entry(vendor_id, product_id, simulated=False):
    profile = devices.PROFILES[(vendor_id, product_id)]
    family = _families().get((vendor_id, product_id), {})
    return {
        "id": _device_id(vendor_id, product_id),
        "vendorId": vendor_id,
        "productId": product_id,
        "name": profile["name"],
        "family": family.get("family"),
        "familyName": family.get("familyName") or profile["name"],
        "simulated": bool(simulated),
    }


# --------------------------------------------------------------------------
# Keys that can be mapped to buttons
# --------------------------------------------------------------------------


def _survives_param_syntax(token):
    """True if rivalcfg's ``buttons(...)`` parser gives this token back intact."""
    try:
        parsed = helpers.parse_param_string("buttons(button1=%s; layout=qwerty)" % token)
        return parsed["buttons"].get("button1") == token
    except Exception:
        return False


def _key_table(layout_module):
    """Describe a rivalcfg key layout.

    Returns ``(keys, lookup)``: ``keys`` is a list of ``{id, label, code}``
    where ``id`` is a spelling rivalcfg's ``buttons(...)`` syntax accepts
    (some keys, like ``;``, only work through an alias), and ``lookup`` maps
    every accepted spelling to that id.
    """
    aliases = {}
    for alias, target in layout_module.aliases.items():
        aliases.setdefault(target, []).append(alias.lower())

    keys = []
    lookup = {}
    for label, code in layout_module.layout.items():
        spellings = [label.lower()] + aliases.get(label, [])
        usable = [s for s in spellings if _survives_param_syntax(s)]
        if not usable:
            continue  # cannot be written in rivalcfg's syntax (e.g. "Keypad=")
        token = next((s for s in usable if _ALNUM.match(s)), usable[0])
        keys.append({"id": token, "label": label, "code": code})
        for spelling in spellings:
            lookup[spelling] = token
    return keys, lookup


_KEYS = None


def _keys():
    global _KEYS
    if _KEYS is None:
        layouts = {}
        lookup = {}
        for name, module in buttons_handler.LAYOUTS.items():
            keys, key_lookup = _key_table(module)
            layouts[name] = keys
            lookup.update(key_lookup)
        multimedia, multimedia_lookup = _key_table(layout_multimedia)
        # rivalcfg tries multimedia names before keyboard names.
        lookup.update(multimedia_lookup)
        lookup.update(
            {
                "disable": "disabled",
                "disabled": "disabled",
                "dpi": "dpi",
                "scrollup": "scrollup",
                "scrolldown": "scrolldown",
                "scrolldwn": "scrolldown",
                "scrolldn": "scrolldown",
            }
        )
        _KEYS = {"layouts": layouts, "multimedia": multimedia, "lookup": lookup}
    return _KEYS


#: Models whose firmware is known to read several keys from one button slot,
#: and how many. Checked on real hardware only for the families listed here.
COMBO_KEYS = {"rival5": 4}

#: Set by the app (`options`). `untestedCombos` offers combinations on every
#: model whose button slots have room, for people who want to try their mouse.
OPTIONS = {"untestedCombos": False}
#: Keys tried in one slot on a model nobody has checked.
UNTESTED_COMBO_KEYS = 4

#: Modifier keys, in the order a combination is written.
MODIFIERS = (
    "leftctrl",
    "leftshift",
    "leftalt",
    "leftsuper",
    "rightctrl",
    "rightshift",
    "rightalt",
    "rightsuper",
)


def _split_combo(action):
    """``leftctrl+leftshift+f12`` -> its keys. A key id may itself end in ``+``."""
    parts = []
    for part in str(action).strip().lower().split("+"):
        if part == "" and parts:
            parts[-1] += "+"
        else:
            parts.append(part.strip())
    return parts


def _is_combo(action):
    return len(_split_combo(action)) > 1


def _canonical_combo(parts):
    """Canonical spelling: known ids, no repeats, modifiers first."""
    lookup = _keys()["lookup"]
    keys = []
    for part in parts:
        key = lookup.get(part, part)
        if key not in keys:
            keys.append(key)
    ordered = [key for key in MODIFIERS if key in keys]
    ordered += [key for key in keys if key not in MODIFIERS]
    return "+".join(ordered)


def _canonical_action(raw, button_ids):
    token = str(raw).strip().lower()
    if token in button_ids:
        return token
    parts = _split_combo(token)
    if len(parts) > 1:
        return _canonical_combo(parts)
    return _keys()["lookup"].get(token, token)


# --------------------------------------------------------------------------
# Schema: what a setting looks like to the UI
# --------------------------------------------------------------------------


def _schema_choice(info):
    return {
        "kind": "choice",
        "options": handlers.choice.choices_to_list(info["choices"]),
        "numeric": all(
            isinstance(key, int) and not isinstance(key, bool) for key in info["choices"]
        ),
    }


def _range_bounds(info):
    low, high, step = info["input_range"]
    bounds = {"min": int(low), "max": int(high), "step": int(step)}
    if "output_choices" in info:
        bounds["allowed"] = sorted(int(value) for value in info["output_choices"])
    return bounds


def _schema_range(info):
    schema = {"kind": "range"}
    schema.update(_range_bounds(info))
    return schema


def _schema_dpi(info):
    schema = {"kind": "dpi", "maxPresets": int(info["max_preset_count"])}
    schema.update(_range_bounds(info))
    return schema


def _schema_dpi_xy(info):
    schema = _schema_dpi(info)
    schema["kind"] = "dpi_xy"
    return schema


def _schema_color(info):
    return {"kind": "color"}


def _schema_reactive_color(info):
    return {"kind": "reactive_color"}


def _schema_gradient(info):
    return {"kind": "gradient", "maxStops": MAX_GRADIENT_STOPS}


def _schema_buttons(info):
    button_ids = [label.lower() for label in info["buttons"]]
    buttons = []
    for label, button in info["buttons"].items():
        buttons.append(
            {
                "id": label.lower(),
                "label": label,
                "default": _canonical_action(button.get("default", label), button_ids),
                # A button whose id is 0 cannot be the *target* of a mapping:
                # rivalcfg would write "disabled" instead.
                "targetable": bool(button.get("id")),
            }
        )
    special = []
    if info.get("button_disable") is not None:
        special.append("disabled")
    if info.get("button_dpi_switch") is not None:
        special.append("dpi")
    if info.get("button_scroll_up") is not None:
        special.append("scrollup")
    if info.get("button_scroll_down") is not None:
        special.append("scrolldown")
    return {
        "kind": "buttons",
        "buttons": buttons,
        "special": special,
        "layouts": sorted(buttons_handler.LAYOUTS) if info.get("button_keyboard") is not None else [],
        "multimedia": info.get("button_multimedia") is not None,
        # Raised by _device_schema for models known to take key combinations.
        "maxKeys": 1,
    }


def _schema_action(info):
    return {"kind": "action"}


_SCHEMAS = {
    "choice": _schema_choice,
    "range": _schema_range,
    "range_choice": _schema_range,
    "multidpi_range": _schema_dpi,
    "multidpi_range_choice": _schema_dpi,
    "multidpi_range_choice_xy": _schema_dpi_xy,
    "rgbcolor": _schema_color,
    "reactive_rgbcolor": _schema_reactive_color,
    "rgbgradient": _schema_gradient,
    "rgbgradientv2": _schema_gradient,
    "buttons": _schema_buttons,
    "none": _schema_action,
}


# --------------------------------------------------------------------------
# Normalising: rivalcfg's stored/default values -> canonical JSON
# --------------------------------------------------------------------------


def _norm_choice(schema, value):
    text = str(value)
    if text not in schema["options"]:
        raise ValueError("not one of the choices: %r" % (value,))
    return text


def _norm_range(schema, value):
    return int(value)


def _norm_dpi(schema, value):
    if isinstance(value, bool):
        raise ValueError("not a DPI list: %r" % (value,))
    if isinstance(value, (int, float)):
        return [int(value)]
    if isinstance(value, (list, tuple)):
        return [int(item) for item in value]
    return [int(item) for item in str(value).replace(" ", "").split(",")]


def _norm_dpi_xy(schema, value):
    pairs = handlers.multidpi_range_choice_xy.normalize_value(value)
    return [{"x": int(pair[0]), "y": int(pair[1])} for pair in pairs]


def _norm_color(schema, value):
    if isinstance(value, (tuple, list)) and len(value) == 3:
        return _hex(value)
    if isinstance(value, str) and color_helpers.is_color(value.strip()):
        return _hex(color_helpers.parse_color_string(value.strip()))
    raise ValueError("not a colour: %r" % (value,))


def _norm_reactive_color(schema, value):
    if value is None or str(value).strip().lower() in ("off", "disable"):
        return None
    return _norm_color(schema, value)


def _norm_gradient(schema, value):
    if isinstance(value, (tuple, list)) or (
        isinstance(value, str) and color_helpers.is_color(value.strip())
    ):
        return {"kind": "solid", "color": _norm_color(schema, value)}
    if isinstance(value, str):
        parsed = helpers.parse_param_string(
            value,
            value_parsers={
                "rgbgradient": {
                    "duration": int,
                    "colors": color_helpers.parse_color_gradient_string,
                }
            },
        )
        value = parsed["rgbgradient"]
    if not isinstance(value, dict) or not value.get("colors"):
        raise ValueError("not a gradient: %r" % (value,))
    stops = []
    for stop in value["colors"]:
        color = stop["color"]
        stops.append(
            {
                "pos": int(stop.get("pos", 0)),
                "color": _norm_color(schema, color),
            }
        )
    return {"kind": "gradient", "duration": int(value.get("duration", 1000)), "stops": stops}


def _norm_buttons(schema, value):
    if isinstance(value, str) and value.strip().lower() == "default":
        given = {}
    elif isinstance(value, str):
        given = helpers.parse_param_string(value)["buttons"]
    elif isinstance(value, dict):
        given = value.get("buttons", value)
    else:
        raise ValueError("not a buttons mapping: %r" % (value,))

    given = {str(key).strip().lower(): str(item).strip() for key, item in given.items()}
    layout = given.pop("layout", "qwerty").lower()
    button_ids = [button["id"] for button in schema["buttons"]]
    unknown = [key for key in given if key not in button_ids]
    if unknown:
        raise ValueError("unknown button(s): %s" % ", ".join(sorted(unknown)))

    mapping = {}
    for button in schema["buttons"]:
        raw = given.get(button["id"], "default")
        if raw.lower() == "default":
            mapping[button["id"]] = button["default"]
        else:
            mapping[button["id"]] = _canonical_action(raw, button_ids)
    return {"layout": layout, "map": mapping}


def _norm_raw(schema, value):
    if value is None or isinstance(value, (str, int, float, bool)):
        return None if value is None else str(value)
    return json.dumps(value)


_NORMALIZERS = {
    "choice": _norm_choice,
    "range": _norm_range,
    "dpi": _norm_dpi,
    "dpi_xy": _norm_dpi_xy,
    "color": _norm_color,
    "reactive_color": _norm_reactive_color,
    "gradient": _norm_gradient,
    "buttons": _norm_buttons,
    "raw": _norm_raw,
}


def _normalize(schema, value):
    return _NORMALIZERS[schema["kind"]](schema, value)


# --------------------------------------------------------------------------
# Formatting: canonical JSON -> rivalcfg command-line syntax
# --------------------------------------------------------------------------


def _fmt_color(value):
    if not isinstance(value, str) or not _HEX_COLOR.match(value.lower()):
        raise ValueError("expected a #rrggbb colour, got %r" % (value,))
    return value.lower()


def _fmt_int(value):
    if isinstance(value, bool) or not isinstance(value, (int, float)):
        raise ValueError("expected a number, got %r" % (value,))
    return "%d" % int(value)


def _fmt_choice(schema, value):
    return str(value)


def _fmt_range(schema, value):
    return _fmt_int(value)


def _fmt_dpi(schema, value):
    if not isinstance(value, list) or not value:
        raise ValueError("expected a non-empty list of DPI values")
    return ",".join(_fmt_int(item) for item in value)


def _fmt_dpi_xy(schema, value):
    if not isinstance(value, list) or not value:
        raise ValueError("expected a non-empty list of {x, y} DPI values")
    parts = []
    for item in value:
        x, y = _fmt_int(item["x"]), _fmt_int(item["y"])
        parts.append(x if x == y else "%s:%s" % (x, y))
    return ",".join(parts)


def _fmt_reactive_color(schema, value):
    return "off" if value is None else _fmt_color(value)


def _fmt_gradient(schema, value):
    if not isinstance(value, dict):
        raise ValueError("expected a gradient object")
    if value.get("kind") == "solid":
        return _fmt_color(value.get("color"))
    stops = value.get("stops") or []
    if not stops:
        raise ValueError("a gradient needs at least one colour stop")
    if len(stops) > schema.get("maxStops", MAX_GRADIENT_STOPS):
        raise ValueError("a gradient can have at most %d colour stops" % MAX_GRADIENT_STOPS)
    # The editor keeps stops in the order they were made; rivalcfg reads them by position.
    stops = sorted(stops, key=lambda stop: stop["pos"])
    colors = ", ".join("%s%%: %s" % (_fmt_int(s["pos"]), _fmt_color(s["color"])) for s in stops)
    return "rgbgradient(duration=%s; colors=%s)" % (_fmt_int(value.get("duration", 1000)), colors)


def _checked_combo(schema, value, button, action):
    limit = schema.get("maxKeys", 1)
    if limit < 2:
        raise ValueError("this mouse cannot send a key combination from one button")
    layout = str(value.get("layout", "qwerty")).lower()
    known = {key["id"] for key in _keys()["layouts"].get(layout, [])}
    combo = _canonical_combo(_split_combo(action))
    keys = _split_combo(combo)
    wrong = [key for key in keys if key not in known]
    if wrong:
        raise ValueError(
            "%s: a combination can only hold keyboard keys, not %s"
            % (button["label"], ", ".join(wrong))
        )
    if len(keys) > limit:
        raise ValueError("%s: at most %d keys in one combination" % (button["label"], limit))
    return combo


def _fmt_buttons(schema, value):
    if not isinstance(value, dict) or not isinstance(value.get("map"), dict):
        raise ValueError("expected a buttons mapping object")
    mapping = value["map"]
    button_ids = [button["id"] for button in schema["buttons"]]
    unknown = [key for key in mapping if key not in button_ids]
    if unknown:
        raise ValueError("unknown button(s): %s" % ", ".join(sorted(unknown)))
    parts = []
    for button in schema["buttons"]:
        action = str(mapping.get(button["id"], button["default"])).strip()
        if _is_combo(action):
            action = _checked_combo(schema, value, button, action)
        if not _survives_param_syntax(action):
            raise ValueError("%r cannot be written in rivalcfg's buttons syntax" % (action,))
        parts.append("%s=%s" % (button["id"], action))
    parts.append("layout=%s" % str(value.get("layout", "qwerty")).lower())
    return "buttons(%s)" % "; ".join(parts)


def _fmt_raw(schema, value):
    return str(value)


_FORMATTERS = {
    "choice": _fmt_choice,
    "range": _fmt_range,
    "dpi": _fmt_dpi,
    "dpi_xy": _fmt_dpi_xy,
    "color": lambda schema, value: _fmt_color(value),
    "reactive_color": _fmt_reactive_color,
    "gradient": _fmt_gradient,
    "buttons": _fmt_buttons,
    "raw": _fmt_raw,
}


def _format(schema, value):
    """Canonical value -> the string rivalcfg's CLI takes (None for actions)."""
    if schema["kind"] == "action":
        return None
    try:
        return _FORMATTERS[schema["kind"]](schema, value)
    except BridgeError:
        raise
    except Exception as error:
        raise BridgeError("INVALID_VALUE", str(error))


# --------------------------------------------------------------------------
# Settings schema for a whole device
# --------------------------------------------------------------------------


def _setting_schema(name, info):
    value_type = info.get("value_type") or "none"
    schema = {
        "name": name,
        "label": info.get("label") or name,
        "description": info.get("description") or "",
        "cli": [str(flag) for flag in info.get("cli") or []],
        "valueType": value_type,
    }
    builder = _SCHEMAS.get(value_type)
    try:
        if builder is None:
            raise KeyError(value_type)
        schema.update(builder(info))
    except Exception:
        # A value type this bridge does not know (a newer rivalcfg), or a
        # profile shaped differently than expected: fall back to raw text.
        schema["kind"] = "raw"

    if schema["kind"] == "action":
        return schema

    default = info.get("default")
    try:
        schema["default"] = _normalize(schema, default)
    except Exception:
        schema["kind"] = "raw"
        for key in list(schema):
            if key not in ("name", "label", "description", "cli", "valueType", "kind"):
                del schema[key]
        schema["default"] = _norm_raw(schema, default)
    return schema


def _combo_keys(profile):
    """How many keys one button of this model can send together (1: no combinations)."""
    key = (profile.get("vendor_id"), profile.get("product_id"))
    known = COMBO_KEYS.get(_families().get(key, {}).get("family"))
    if known is None:
        return UNTESTED_COMBO_KEYS if OPTIONS["untestedCombos"] else 1
    return known


def _device_schema(profile):
    schemas = [_setting_schema(name, info) for name, info in profile["settings"].items()]
    limit = _combo_keys(profile)
    for schema in schemas:
        if schema["kind"] == "buttons" and schema["layouts"]:
            info = profile["settings"][schema["name"]]
            # One byte of a slot says "keyboard"; the rest can hold keys.
            schema["maxKeys"] = max(1, min(limit, int(info["button_field_length"]) - 1))
    return schemas


# --------------------------------------------------------------------------
# Validation through rivalcfg's own argument parser
# --------------------------------------------------------------------------


class _RaisingParser(argparse.ArgumentParser):
    def error(self, message):
        raise BridgeError("INVALID_VALUE", re.sub(r"^argument [^:]+: ", "", message))


def _mouse_parser(profile):
    parser = _RaisingParser(prog="rivalcfg", add_help=False)
    rivalcfg_cli.add_mouse_cli(parser, profile)
    return parser


def _flag(schema):
    flags = schema["cli"]
    if not flags:
        raise BridgeError("INVALID_VALUE", "%s has no command-line option" % schema["label"])
    return next((flag for flag in flags if flag.startswith("--")), flags[0])


def _argv_for(schema, text):
    """The argv fragment for one setting (``text`` is None for actions)."""
    flag = _flag(schema)
    if text is None:
        return [flag]
    return [flag, text]


def _parser_argv(schema, text):
    """Like ``_argv_for``, but safe to feed straight to argparse.

    ``--flag=value`` keeps a value that starts with a dash from being read as
    another option.
    """
    flag = _flag(schema)
    if text is None:
        return [flag]
    if flag.startswith("--"):
        return ["%s=%s" % (flag, text)]
    return [flag, text]


def _parsed_calls(parser, schemas, argv):
    """What rivalcfg's ``main()`` would call for this argv, in its own order.

    rivalcfg walks the parsed namespace and calls ``set_<name>(value)`` for
    every value that is set. The order of that walk is *not* the order of the
    profile: handlers that validate through a custom argparse action (colours,
    gradients, button maps) land after the plain ones. Deriving the order from
    the same parser keeps the bridge identical to the CLI by construction.
    """
    namespace = parser.parse_args(argv)
    calls = []
    for key, value in vars(namespace).items():
        name = key.lower()
        if value is None or name not in schemas:
            continue
        calls.append((name, value))
    return calls


def _prepare(profile, values):
    """Format and validate canonical values.

    Returns ``(argv, calls, errors)``: the rivalcfg argv fragment (profile
    order, as a person would type it), the ``(name, value)`` setter calls in
    the order rivalcfg would make them, and per-setting errors. ``calls`` is
    empty whenever there are errors.
    """
    if not isinstance(values, dict):
        raise BridgeError("INVALID_PARAMS", "'values' must be an object")
    schemas = {schema["name"]: schema for schema in _device_schema(profile)}
    unknown = [name for name in values if name not in schemas]
    if unknown:
        raise BridgeError(
            "INVALID_PARAMS", "This device has no setting named %s" % ", ".join(sorted(unknown))
        )
    parser = _mouse_parser(profile)
    argv, parser_argv, errors = [], [], []
    for name, schema in schemas.items():
        if name not in values:
            continue
        try:
            text = _format(schema, values[name])
            fragment = _parser_argv(schema, text)
            # Checked one at a time so an error names the setting it belongs to.
            if not _parsed_calls(parser, schemas, fragment):
                raise BridgeError(
                    "INVALID_VALUE", "rivalcfg did not accept a value for %s" % schema["label"]
                )
            argv.extend(_argv_for(schema, text))
            parser_argv.extend(fragment)
        except BridgeError as error:
            errors.append({"name": name, "message": error.message})
    calls = [] if errors else _parsed_calls(parser, schemas, parser_argv)
    return argv, calls, errors


# --------------------------------------------------------------------------
# Device access
# --------------------------------------------------------------------------


def _open_mouse(vendor_id, product_id):
    _get_profile(vendor_id, product_id)
    try:
        return rivalcfg_mouse.get_mouse(vendor_id, product_id)
    except usbhid.DeviceNotFound as error:
        raise BridgeError("DEVICE_NOT_FOUND", str(error))
    except (IOError, OSError) as error:
        hint = None
        if sys.platform.startswith("linux"):
            hint = "Check the udev rules: sudo rivalcfg --update-udev, then replug the mouse."
        raise BridgeError("DEVICE_OPEN_FAILED", "Could not open the device: %s" % error, hint)


def _scan():
    """Supported devices that are plugged in (or simulated when running dry)."""
    found = []
    seen = set()

    def add(key, simulated):
        if key in devices.PROFILES and key not in seen:
            seen.add(key)
            found.append(_device_entry(key[0], key[1], simulated))

    if _is_dry():
        requested = os.environ.get("RIVALSTUDIO_DEMO", "")
        forced = os.environ.get("RIVALCFG_PROFILE", "")
        for part in re.split(r"[,; ]+", requested + "," + forced):
            if part and part != "0000:0000":
                try:
                    add(_parse_device_id(part), True)
                except BridgeError:
                    pass
        return found

    try:
        import hid

        for vendor_id in sorted({key[0] for key in devices.PROFILES}):
            for interface in hid.enumerate(vendor_id, 0):
                add((interface["vendor_id"], interface["product_id"]), False)
    except Exception:
        for device in devices.list_plugged_devices():
            add((device["vendor_id"], device["product_id"]), False)
    return found


# --------------------------------------------------------------------------
# Methods
# --------------------------------------------------------------------------


def m_hello(params):
    keys = _keys()
    udev_info = None
    # Inside a Flatpak the host's /etc is out of sight, so nothing can be said about its rules.
    if sys.platform.startswith("linux") and not os.environ.get("FLATPAK_ID"):
        installed = os.path.isfile(udev.RULES_FILE_PATH)
        udev_info = {
            "installed": installed,
            "upToDate": bool(installed and udev.is_rules_file_up_to_date()),
            "rulesPath": udev.RULES_FILE_PATH,
            "fixCommand": "sudo rivalcfg --update-udev",
        }
    return {
        "protocol": PROTOCOL_VERSION,
        "bridge": BRIDGE_VERSION,
        "rivalcfg": {
            "version": RIVALCFG_VERSION,
            "path": os.path.dirname(os.path.abspath(rivalcfg.__file__)),
        },
        "python": {"version": platform.python_version(), "executable": sys.executable},
        "platform": sys.platform,
        "dryRun": _is_dry(),
        "udev": udev_info,
        "modelCount": len(devices.PROFILES),
        "keys": {"layouts": keys["layouts"], "multimedia": keys["multimedia"]},
        "namedColors": {name: _hex(rgb) for name, rgb in color_helpers.NAMED_COLORS.items()},
    }


def m_options(params):
    for name in OPTIONS:
        if name in params:
            OPTIONS[name] = bool(params[name])
    return dict(OPTIONS)


def m_devices(params):
    return {"devices": _scan()}


def m_catalog(params):
    return {"models": [_device_entry(vid, pid) for (vid, pid) in devices.PROFILES]}


def m_describe(params):
    vendor_id, product_id = _device_key(params)
    profile = _get_profile(vendor_id, product_id)
    settings = _device_schema(profile)

    path = mouse_settings.get_settings_path(vendor_id, product_id)
    from_file = (not _is_dry()) and os.path.isfile(path)
    problem = None
    stored = None
    try:
        stored = mouse_settings.get_mouse_settings(vendor_id, product_id, profile)
    except Exception as error:
        from_file = False
        problem = "Could not read %s: %s" % (path, error)

    values, unparsed = {}, {}
    for schema in settings:
        if schema["kind"] == "action":
            continue
        name = schema["name"]
        try:
            raw = stored.get(name)
        except Exception:
            raw = profile["settings"][name].get("default")  # missing from the file
        try:
            values[name] = _normalize(schema, raw)
        except Exception:
            values[name] = schema.get("default")
            unparsed[name] = _norm_raw(schema, raw)

    return {
        "device": _device_entry(vendor_id, product_id, _is_dry()),
        "capabilities": {
            "battery": "battery_level" in profile,
            "firmware": "firmware_version" in profile,
            "save": bool(profile.get("save_command")),
        },
        "settings": settings,
        "saved": {
            "source": "file" if from_file else "defaults",
            "path": None if _is_dry() else path,
            "values": values,
            "unparsed": unparsed,
            "problem": problem,
        },
    }


def m_command(params):
    """The equivalent ``rivalcfg`` command line, as an argv list."""
    vendor_id, product_id = _device_key(params)
    profile = _get_profile(vendor_id, product_id)
    values = params.get("values") or {}
    fragment, _calls, errors = _prepare(profile, values)
    for name, value in values.items():
        mapping = value.get("map") if isinstance(value, dict) else None
        if isinstance(mapping, dict) and any(_is_combo(action) for action in mapping.values()):
            errors.append(
                {
                    "name": name,
                    "message": "A key combination cannot be sent with the rivalcfg command.",
                }
            )
    argv = ["rivalcfg"]
    if not params.get("save", True):
        argv.append("--no-save")
    return {"argv": argv + fragment, "errors": errors}


def _send_combo_buttons(mouse, name, value):
    """Send a button mapping that holds key combinations. False if it holds none.

    rivalcfg writes one key per button. For a combination this builds
    rivalcfg's own packet with a single key standing in, then fills that
    button's slot with every key of the combination (the firmware turns
    modifier keys into modifier bits itself), and writes it the way rivalcfg
    would. A mapping without combinations never comes through here.
    """
    info = mouse.mouse_profile["settings"].get(name) or {}
    if info.get("value_type") != "buttons" or not isinstance(value, str):
        return False
    given = {
        str(key).lower(): str(item).lower()
        for key, item in helpers.parse_param_string(value)["buttons"].items()
    }
    combos = {
        button: _split_combo(action)
        for button, action in given.items()
        if button != "layout" and _is_combo(action)
    }
    if not combos:
        return False

    codes = {key["id"]: key["code"] for key in _keys()["layouts"][given.get("layout", "qwerty")]}
    stand_in = dict(given)
    for button, keys in combos.items():
        stand_in[button] = keys[0]
    packet = buttons_handler.process_value(info, {"buttons": stand_in})

    length = info["button_field_length"]
    slots = {label.lower(): button for label, button in info["buttons"].items()}
    for button, keys in combos.items():
        if len(keys) > length - 1:
            raise ValueError("too many keys for %s" % button)
        slot = [info["button_keyboard"]] + [codes[key] for key in keys]
        offset = slots[button]["offset"]
        packet[offset : offset + length] = slot + [0x00] * (length - len(slot))

    mouse._hid_write(
        report_type=info["report_type"],
        data=helpers.merge_bytes(info["command"], packet, info.get("command_suffix", [])),
        packet_length=info.get("packet_length", 0),
    )
    if info.get("readback_length"):
        mouse._hid_device.read(info["readback_length"], timeout_ms=200)
    # Kept in rivalcfg's settings like any other value, so "saved" shows it again.
    mouse.mouse_settings.set(name, value)
    return True


def m_apply(params):
    vendor_id, product_id = _device_key(params)
    profile = _get_profile(vendor_id, product_id)
    save = bool(params.get("save"))
    _argv, calls, errors = _prepare(profile, params.get("values") or {})
    if errors:
        # Nothing is sent unless every value is acceptable.
        return {"applied": [], "errors": errors, "saved": False}

    applied = []
    saved = False
    mouse = _open_mouse(vendor_id, product_id)
    try:
        for name, value in calls:
            try:
                if not _send_combo_buttons(mouse, name, value):
                    getattr(mouse, "set_%s" % name)(value)
                applied.append(name)
            except (ValueError, KeyError, TypeError) as error:
                errors.append({"name": name, "message": str(error)})
        if save and not errors:
            mouse.save()
            saved = True
    except (IOError, OSError) as error:
        raise BridgeError("DEVICE_IO", "The device stopped responding: %s" % error)
    finally:
        mouse.close()
    return {"applied": applied, "errors": errors, "saved": saved}


def m_reset(params):
    vendor_id, product_id = _device_key(params)
    save = bool(params.get("save"))
    mouse = _open_mouse(vendor_id, product_id)
    try:
        mouse.reset_settings()
        if save:
            mouse.save()
    except (IOError, OSError) as error:
        raise BridgeError("DEVICE_IO", "The device stopped responding: %s" % error)
    finally:
        mouse.close()
    return {"saved": save}


def m_status(params):
    vendor_id, product_id = _device_key(params)
    profile = _get_profile(vendor_id, product_id)
    result = {"battery": None, "firmware": None}
    if "battery_level" not in profile and "firmware_version" not in profile:
        return result
    mouse = _open_mouse(vendor_id, product_id)
    try:
        if "battery_level" in profile:
            battery = mouse.battery
            if battery.get("level") is not None:
                result["battery"] = {
                    "level": int(battery["level"]),
                    "charging": battery.get("is_charging"),
                }
        if "firmware_version" in profile:
            firmware = mouse.firmware_version
            result["firmware"] = None if firmware in ("", "0") else firmware
    except (IOError, OSError) as error:
        raise BridgeError("DEVICE_IO", "The device stopped responding: %s" % error)
    finally:
        mouse.close()
    return result


#: Kinds of settings that newer mice forget when they lose power.
LIGHTING_KINDS = ("color", "reactive_color", "gradient")


def _saved_lighting(vendor_id, product_id):
    """Lighting values from rivalcfg's settings file; empty if nothing was saved."""
    described = m_describe({"device": _device_id(vendor_id, product_id)})
    if described["saved"]["source"] != "file":
        return {}  # factory defaults are not something the user chose
    kinds = {schema["name"]: schema["kind"] for schema in described["settings"]}
    return {
        name: value
        for name, value in described["saved"]["values"].items()
        if kinds.get(name) in LIGHTING_KINDS and name not in described["saved"]["unparsed"]
    }


def m_restore(params):
    """Send lighting values again, without saving.

    Many mice (the Rival 5 among them) do not keep colours in their own
    memory. This re-sends the saved ones plus whatever the app set since
    (``values``, which may be empty). It only ever touches
    lighting, never saves, and skips values the device no longer accepts
    instead of failing as a whole.
    """
    vendor_id, product_id = _device_key(params)
    profile = _get_profile(vendor_id, product_id)
    given = params.get("values")
    if not isinstance(given, dict):
        raise BridgeError("INVALID_PARAMS", "'values' must be an object")
    kinds = {schema["name"]: schema["kind"] for schema in _device_schema(profile)}
    # Start from what rivalcfg has on file for this mouse, then lay what the
    # app sent since on top. Without the first part, a mouse whose colours were
    # only ever set with rivalcfg itself would get nothing back.
    values = _saved_lighting(vendor_id, product_id)
    values.update(given)
    values = {
        name: value for name, value in values.items() if kinds.get(name) in LIGHTING_KINDS
    }
    _argv, _calls, errors = _prepare(profile, values)
    skipped = [error["name"] for error in errors]
    for name in skipped:
        del values[name]
    if not values:
        return {"applied": [], "skipped": skipped}
    result = m_apply(
        {"device": _device_id(vendor_id, product_id), "values": values, "save": False}
    )
    skipped.extend(error["name"] for error in result["errors"])
    return {"applied": result["applied"], "skipped": skipped}


def _restore_with_retry(device_id, values, attempts=4, delay=0.8):
    """Right after login or a replug the device may not be openable yet."""
    for attempt in range(attempts):
        try:
            return m_restore({"device": device_id, "values": values})
        except BridgeError as error:
            if error.code not in ("DEVICE_OPEN_FAILED", "DEVICE_NOT_FOUND", "DEVICE_IO"):
                raise
            if attempt == attempts - 1:
                raise
            time.sleep(delay)


def restore_from_file(path):
    """Restore lighting for every plugged-in mouse that asked for it.

    Reads RivalStudio's profile file. Meant to run once at login, without the
    app. Exit code 0 unless the file itself is unreadable.
    """
    try:
        with open(path, "r", encoding="utf-8") as handle:
            stored = json.load(handle)
        entries = stored.get("devices") or {}
    except FileNotFoundError:
        return 0
    except Exception as error:
        sys.stderr.write("rivalstudio: cannot read %s: %s\n" % (path, error))
        return 1
    # These values were accepted when the app sent them, whatever its settings were then.
    OPTIONS["untestedCombos"] = True
    for device in _scan():
        entry = entries.get(device["id"])
        if not isinstance(entry, dict) or not entry.get("restoreOnConnect"):
            continue
        try:
            result = _restore_with_retry(device["id"], entry.get("last") or {})
            sys.stderr.write(
                "rivalstudio: %s: restored %d setting(s)\n" % (device["name"], len(result["applied"]))
            )
        except BridgeError as error:
            sys.stderr.write("rivalstudio: %s: %s\n" % (device["name"], error.message))
    return 0


METHODS = {
    "restore": m_restore,
    "hello": m_hello,
    "options": m_options,
    "devices": m_devices,
    "catalog": m_catalog,
    "describe": m_describe,
    "command": m_command,
    "apply": m_apply,
    "reset": m_reset,
    "status": m_status,
}


def handle(method, params=None):
    """Run one method. Raises BridgeError on failure."""
    if _IMPORT_ERROR is not None:
        raise BridgeError(
            "RIVALCFG_IMPORT_FAILED",
            "This Python cannot import rivalcfg: %s" % _IMPORT_ERROR,
        )
    function = METHODS.get(method)
    if function is None:
        raise BridgeError("UNKNOWN_METHOD", "Unknown method %r" % (method,))
    return function(params if isinstance(params, dict) else {})


def respond(request_id, method, params):
    """Run one method and wrap the outcome as a protocol response."""
    try:
        return {"id": request_id, "ok": True, "result": handle(method, params)}
    except BridgeError as error:
        return {"id": request_id, "ok": False, "error": error.to_json()}
    except Exception as error:
        traceback.print_exc(file=sys.stderr)
        return {
            "id": request_id,
            "ok": False,
            "error": {"code": "INTERNAL", "message": "%s: %s" % (type(error).__name__, error)},
        }


# --------------------------------------------------------------------------
# Transport
# --------------------------------------------------------------------------


class _Output:
    """Owns the real stdout. Everything else that prints goes to stderr."""

    def __init__(self):
        self._lock = threading.Lock()
        self._stream = os.fdopen(os.dup(sys.stdout.fileno()), "w", encoding="utf-8")
        os.dup2(sys.stderr.fileno(), sys.stdout.fileno())
        sys.stdout = sys.stderr

    def send(self, message):
        text = json.dumps(message, separators=(",", ":"), default=str)
        with self._lock:
            self._stream.write(text + "\n")
            self._stream.flush()


def serve():
    output = _Output()
    io_lock = threading.RLock()
    stop = threading.Event()

    def scanner():
        last = None
        while not stop.is_set():
            try:
                with io_lock:
                    current = _scan()
                if current != last:
                    last = current
                    output.send({"event": "devices", "devices": current})
            except Exception:
                traceback.print_exc(file=sys.stderr)
            stop.wait(SCAN_INTERVAL_SECONDS)

    if _IMPORT_ERROR is None:
        threading.Thread(target=scanner, name="device-scan", daemon=True).start()

    for line in sys.stdin:
        line = line.strip()
        if not line:
            continue
        try:
            request = json.loads(line)
            request_id = request.get("id")
            method = request.get("method")
            params = request.get("params")
        except Exception as error:
            output.send(
                {
                    "id": None,
                    "ok": False,
                    "error": {"code": "INVALID_REQUEST", "message": "Not a JSON request: %s" % error},
                }
            )
            continue
        with io_lock:
            response = respond(request_id, method, params)
        output.send(response)
    stop.set()
    return 0


def call(method, params_text):
    output = _Output()
    try:
        params = json.loads(params_text) if params_text else {}
    except Exception as error:
        output.send(
            {
                "id": None,
                "ok": False,
                "error": {"code": "INVALID_REQUEST", "message": "PARAMS is not JSON: %s" % error},
            }
        )
        return 2
    response = respond(None, method, params)
    output.send(response)
    return 0 if response["ok"] else 1


def main(argv=None):
    parser = argparse.ArgumentParser(
        prog="rivalstudio_bridge", description="JSON interface on top of rivalcfg."
    )
    parser.add_argument("--version", action="version", version=BRIDGE_VERSION)
    commands = parser.add_subparsers(dest="command", required=True)
    commands.add_parser("serve", help="newline-delimited JSON requests on stdin")
    one_shot = commands.add_parser("call", help="run one method and print the response")
    one_shot.add_argument("method")
    one_shot.add_argument("params", nargs="?", default="", help="JSON object (default: {})")
    restore = commands.add_parser("restore", help="re-send saved lighting to plugged-in mice")
    restore.add_argument("--file", required=True, help="RivalStudio's profiles.json")
    arguments = parser.parse_args(argv)
    if arguments.command == "serve":
        return serve()
    if arguments.command == "restore":
        if _IMPORT_ERROR is not None:
            sys.stderr.write("rivalstudio: cannot import rivalcfg: %s\n" % _IMPORT_ERROR)
            return 1
        return restore_from_file(arguments.file)
    return call(arguments.method, arguments.params)


if __name__ == "__main__":
    sys.exit(main())
