"""Tests for the RivalStudio bridge.

Everything here runs with ``RIVALCFG_DRY`` set, so rivalcfg uses its fake
device and never touches a real mouse — even when one is plugged in.

Run with::

    python3 -m unittest discover -s bridge -p 'test_*.py'
"""

import json
import os
import subprocess
import sys
import unittest

# Must be set before rivalcfg or the bridge are imported.
os.environ["RIVALCFG_DRY"] = "1"
os.environ["RIVALCFG_DEBUG_NO_COMMAND_DELAY"] = "1"
os.environ.pop("RIVALCFG_PROFILE", None)
os.environ.pop("RIVALSTUDIO_DEMO", None)

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

import rivalstudio_bridge as bridge  # noqa: E402
from rivalcfg import __main__ as rivalcfg_main  # noqa: E402
from rivalcfg import devices, usbhid  # noqa: E402

BRIDGE_PATH = os.path.join(os.path.dirname(os.path.abspath(__file__)), "rivalstudio_bridge.py")
ALL_MODELS = sorted(devices.PROFILES)

# Belt and braces: even code paths that ignore RIVALCFG_DRY cannot see real
# hardware from this process. It also keeps rivalcfg's per-model scan fast.
usbhid.hid.enumerate = lambda *args, **kwargs: []
RIVAL5 = "1038:183c"


def device_id(key):
    return "%04x:%04x" % key


def describe(key):
    return bridge.handle("describe", {"device": device_id(key)})


def defaults(description):
    """Canonical default value for every setting that takes a value."""
    return {
        setting["name"]: setting["default"]
        for setting in description["settings"]
        if setting["kind"] != "action"
    }


class Recorder:
    """Captures every HID report rivalcfg writes to its fake device."""

    def __init__(self):
        self.reports = []
        self._write = usbhid.FakeDevice.write
        self._feature = usbhid.FakeDevice.send_feature_report

    def __enter__(self):
        recorder = self

        def write(device, data):
            recorder.reports.append(("output", bytes(data)))
            return recorder._write(device, data)

        def send_feature_report(device, data):
            recorder.reports.append(("feature", bytes(data)))
            return recorder._feature(device, data)

        usbhid.FakeDevice.write = write
        usbhid.FakeDevice.send_feature_report = send_feature_report
        return self

    def __exit__(self, *exc_info):
        usbhid.FakeDevice.write = self._write
        usbhid.FakeDevice.send_feature_report = self._feature


def run_rivalcfg_cli(key, argv):
    """Run the real ``rivalcfg`` entry point in-process against a fake device."""
    os.environ["RIVALCFG_PROFILE"] = device_id(key)
    stderr, sys.stderr = sys.stderr, open(os.devnull, "w")
    try:
        rivalcfg_main.main(argv)
    except SystemExit as exit_:
        if exit_.code not in (0, None):
            raise AssertionError("rivalcfg %r exited with %r" % (argv, exit_.code))
    finally:
        sys.stderr.close()
        sys.stderr = stderr
        os.environ.pop("RIVALCFG_PROFILE", None)


class SafetyTest(unittest.TestCase):
    def test_runs_dry(self):
        self.assertIn("RIVALCFG_DRY", os.environ)
        self.assertTrue(bridge.handle("hello")["dryRun"])

    def test_dry_run_lists_no_real_devices(self):
        self.assertEqual(bridge.handle("devices"), {"devices": []})


class HelloTest(unittest.TestCase):
    def test_shape(self):
        hello = bridge.handle("hello")
        json.dumps(hello)
        self.assertEqual(hello["protocol"], bridge.PROTOCOL_VERSION)
        self.assertEqual(hello["modelCount"], len(devices.PROFILES))
        self.assertIn("qwerty", hello["keys"]["layouts"])
        self.assertEqual(hello["namedColors"]["fuchsia"], "#ff00ff")

    def test_key_ids_are_unique_and_lowercase(self):
        keys = bridge.handle("hello")["keys"]
        for table in list(keys["layouts"].values()) + [keys["multimedia"]]:
            ids = [key["id"] for key in table]
            self.assertEqual(len(ids), len(set(ids)))
            self.assertTrue(all(key_id == key_id.lower() for key_id in ids))


class CatalogTest(unittest.TestCase):
    def test_covers_every_model(self):
        models = bridge.handle("catalog")["models"]
        self.assertEqual(len(models), len(devices.PROFILES))
        self.assertTrue(all(model["family"] for model in models))
        self.assertEqual(
            next(m for m in models if m["id"] == RIVAL5)["family"],
            "rival5",
        )


class DescribeTest(unittest.TestCase):
    def test_every_model_describes_cleanly(self):
        known_kinds = set(bridge._NORMALIZERS) | {"action"}
        for key in ALL_MODELS:
            with self.subTest(device=device_id(key)):
                description = describe(key)
                json.dumps(description)
                self.assertEqual(description["saved"]["unparsed"], {})
                self.assertEqual(description["saved"]["source"], "defaults")
                for setting in description["settings"]:
                    self.assertIn(setting["kind"], known_kinds)
                    # No profile shipped with this rivalcfg should need the raw fallback.
                    self.assertNotEqual(setting["kind"], "raw", setting["name"])
                    if setting["kind"] != "action":
                        if setting["kind"] != "reactive_color":  # null means "off"
                            self.assertIsNotNone(setting["default"], setting["name"])
                        self.assertEqual(
                            description["saved"]["values"][setting["name"]],
                            setting["default"],
                        )

    def test_rival5(self):
        description = describe((0x1038, 0x183C))
        by_name = {setting["name"]: setting for setting in description["settings"]}
        self.assertEqual(by_name["sensitivity"]["kind"], "dpi")
        self.assertEqual(by_name["sensitivity"]["default"], [400, 800, 1200, 2400, 3200])
        self.assertEqual(by_name["sensitivity"]["maxPresets"], 5)
        self.assertEqual(by_name["polling_rate"]["options"], ["125", "250", "500", "1000"])
        self.assertEqual(by_name["wheel_color"]["default"], "#ff1800")
        self.assertEqual(by_name["reactive_color"]["default"], "#ffffff")
        self.assertEqual(by_name["rainbow_effect"]["kind"], "action")
        buttons = by_name["buttons_mapping"]
        self.assertEqual(len(buttons["buttons"]), 11)
        self.assertEqual(buttons["default"]["map"]["button9"], "dpi")
        self.assertEqual(buttons["special"], ["disabled", "dpi"])
        self.assertEqual(description["capabilities"], {"battery": False, "firmware": False, "save": True})

    def test_unknown_device(self):
        with self.assertRaises(bridge.BridgeError) as caught:
            bridge.handle("describe", {"device": "1038:ffff"})
        self.assertEqual(caught.exception.code, "UNSUPPORTED_DEVICE")


class NormalizeTest(unittest.TestCase):
    """Values as people actually typed them into the rivalcfg CLI."""

    def setUp(self):
        self.schema = {s["name"]: s for s in describe((0x1038, 0x183C))["settings"]}

    def norm(self, name, value):
        return bridge._normalize(self.schema[name], value)

    def test_colors(self):
        self.assertEqual(self.norm("wheel_color", "fuchsia"), "#ff00ff")
        self.assertEqual(self.norm("wheel_color", "F00"), "#ff0000")
        self.assertEqual(self.norm("wheel_color", "#00FF7f"), "#00ff7f")
        self.assertEqual(self.norm("wheel_color", [1, 2, 3]), "#010203")

    def test_reactive_color(self):
        self.assertIsNone(self.norm("reactive_color", "off"))
        self.assertIsNone(self.norm("reactive_color", "Disable"))
        self.assertEqual(self.norm("reactive_color", "white"), "#ffffff")

    def test_dpi(self):
        self.assertEqual(self.norm("sensitivity", "1200,600"), [1200, 600])
        self.assertEqual(self.norm("sensitivity", " 400 , 800 "), [400, 800])
        self.assertEqual(self.norm("sensitivity", 1600), [1600])

    def test_choice(self):
        self.assertEqual(self.norm("led_brightness", "50"), "50")
        self.assertEqual(self.norm("polling_rate", 1000), "1000")
        with self.assertRaises(ValueError):
            self.norm("polling_rate", 999)

    def test_buttons(self):
        value = self.norm("buttons_mapping", "buttons(Button6=PlayPause; button8=ESC; BUTTON7=;layout=QWERTY)")
        self.assertEqual(value["layout"], "qwerty")
        self.assertEqual(value["map"]["button6"], "playpause")
        self.assertEqual(value["map"]["button8"], "escape")
        self.assertEqual(value["map"]["button1"], "button1")  # untouched → default
        self.assertEqual(self.norm("buttons_mapping", "default"), self.schema["buttons_mapping"]["default"])

    def test_dpi_xy(self):
        schema = {s["name"]: s for s in describe((0x1038, 0x1870))["settings"]}
        self.assertEqual(schema["sensitivity"]["kind"], "dpi_xy")
        self.assertEqual(
            bridge._normalize(schema["sensitivity"], "800:1000, 1600"),
            [{"x": 800, "y": 1000}, {"x": 1600, "y": 1600}],
        )

    def test_gradient(self):
        schema = {s["name"]: s for s in describe((0x1038, 0x1724))["settings"]}
        gradient = schema["logo_color"]["default"]
        self.assertEqual(gradient["kind"], "gradient")
        self.assertEqual(gradient["duration"], 1000)
        self.assertEqual(
            gradient["stops"],
            [
                {"pos": 0, "color": "#ff0000"},
                {"pos": 33, "color": "#00ff00"},
                {"pos": 66, "color": "#0000ff"},
            ],
        )
        self.assertEqual(
            bridge._normalize(schema["logo_color"], "red"), {"kind": "solid", "color": "#ff0000"}
        )


class RoundTripTest(unittest.TestCase):
    def test_format_then_normalize_is_identity_for_every_default(self):
        for key in ALL_MODELS:
            description = describe(key)
            for setting in description["settings"]:
                if setting["kind"] == "action":
                    continue
                with self.subTest(device=device_id(key), setting=setting["name"]):
                    text = bridge._format(setting, setting["default"])
                    self.assertEqual(bridge._normalize(setting, text), setting["default"])


class ApplyTest(unittest.TestCase):
    def test_defaults_apply_on_every_model(self):
        for key in ALL_MODELS:
            with self.subTest(device=device_id(key)):
                values = defaults(describe(key))
                result = bridge.handle(
                    "apply", {"device": device_id(key), "values": values, "save": True}
                )
                self.assertEqual(result["errors"], [])
                self.assertEqual(sorted(result["applied"]), sorted(values))
                self.assertTrue(result["saved"])

    def test_actions_apply(self):
        result = bridge.handle(
            "apply", {"device": RIVAL5, "values": {"rainbow_effect": True}, "save": False}
        )
        self.assertEqual(result, {"applied": ["rainbow_effect"], "errors": [], "saved": False})

    def test_applies_in_the_order_rivalcfg_does(self):
        # rivalcfg's CLI applies plain values first and colours afterwards,
        # whatever order they were given in.
        result = bridge.handle(
            "apply",
            {
                "device": RIVAL5,
                "values": {"wheel_color": "#112233", "default_lighting": "off", "sensitivity": [800]},
            },
        )
        self.assertEqual(result["applied"], ["sensitivity", "default_lighting", "wheel_color"])

    def test_one_bad_value_blocks_everything(self):
        with Recorder() as recorder:
            result = bridge.handle(
                "apply",
                {
                    "device": RIVAL5,
                    "values": {"wheel_color": "#00ff00", "polling_rate": "999"},
                    "save": True,
                },
            )
        self.assertEqual(result["applied"], [])
        self.assertFalse(result["saved"])
        self.assertEqual([error["name"] for error in result["errors"]], ["polling_rate"])
        self.assertEqual(recorder.reports, [])

    def test_rejects_bad_values(self):
        cases = {
            "wheel_color": "red",  # canonical colours are #rrggbb only
            "sensitivity": [100, 200, 300, 400, 500, 600],
            "led_brightness": "33",
            "buttons_mapping": {"layout": "qwerty", "map": {"button42": "a"}},
        }
        for name, value in cases.items():
            with self.subTest(setting=name):
                result = bridge.handle("apply", {"device": RIVAL5, "values": {name: value}})
                self.assertEqual([error["name"] for error in result["errors"]], [name])

    def test_unknown_setting(self):
        with self.assertRaises(bridge.BridgeError) as caught:
            bridge.handle("apply", {"device": RIVAL5, "values": {"nope": 1}})
        self.assertEqual(caught.exception.code, "INVALID_PARAMS")

    def test_every_key_can_be_mapped(self):
        hello = bridge.handle("hello")
        actions = [key["id"] for key in hello["keys"]["layouts"]["qwerty"]]
        actions += [key["id"] for key in hello["keys"]["multimedia"]]
        actions += ["disabled", "dpi", "button1", "button5", "scrollup"]
        for action in actions:
            with self.subTest(action=action):
                result = bridge.handle(
                    "apply",
                    {
                        "device": RIVAL5,
                        "values": {"buttons_mapping": {"layout": "qwerty", "map": {"button6": action}}},
                    },
                )
                self.assertEqual(result["errors"], [])

    def test_reset(self):
        self.assertEqual(bridge.handle("reset", {"device": RIVAL5, "save": True}), {"saved": True})

    def test_status_without_capabilities(self):
        self.assertEqual(bridge.handle("status", {"device": RIVAL5}), {"battery": None, "firmware": None})


class RestoreTest(unittest.TestCase):
    def test_only_lighting_is_sent_and_nothing_is_saved(self):
        with Recorder() as everything:
            bridge.handle("apply", {"device": RIVAL5, "values": {"z2_color": "#00ff00"}})
        with Recorder() as recorder:
            result = bridge.handle(
                "restore",
                {
                    "device": RIVAL5,
                    "values": {
                        "z2_color": "#00ff00",
                        "sensitivity": [800],
                        "buttons_mapping": {"layout": "qwerty", "map": {"button1": "disabled"}},
                    },
                },
            )
        self.assertEqual(result, {"applied": ["z2_color"], "skipped": []})
        self.assertEqual(recorder.reports, everything.reports)

    def test_falls_back_to_what_rivalcfg_saved(self):
        # Dry runs never read the settings file, so stand in for one.
        real = bridge.m_describe

        def described(params):
            result = real(params)
            result["saved"]["source"] = "file"
            result["saved"]["values"]["logo_color"] = "#ff00ff"
            result["saved"]["values"]["z2_color"] = "#ff00ff"
            return result

        bridge.m_describe = described
        try:
            result = bridge.handle("restore", {"device": RIVAL5, "values": {"z2_color": "#00ff00"}})
            nothing_recorded = bridge.handle("restore", {"device": RIVAL5, "values": {}})
        finally:
            bridge.m_describe = real
        # All saved lighting comes back; what the app sent since wins where both exist.
        self.assertIn("logo_color", result["applied"])
        self.assertIn("z2_color", result["applied"])
        self.assertEqual(len(nothing_recorded["applied"]), len(result["applied"]))
        self.assertGreater(len(result["applied"]), 2)

    def test_nothing_saved_and_nothing_recorded_sends_nothing(self):
        with Recorder() as recorder:
            result = bridge.handle("restore", {"device": RIVAL5, "values": {}})
        self.assertEqual(result, {"applied": [], "skipped": []})
        self.assertEqual(recorder.reports, [])

    def test_bad_stored_values_are_skipped_not_fatal(self):
        result = bridge.handle(
            "restore",
            {"device": RIVAL5, "values": {"z2_color": "nonsense", "logo_color": "#112233", "gone": 1}},
        )
        self.assertEqual(result, {"applied": ["logo_color"], "skipped": ["z2_color"]})

    def test_restore_from_file(self):
        import tempfile

        with tempfile.TemporaryDirectory() as folder:
            path = os.path.join(folder, "profiles.json")
            with open(path, "w", encoding="utf-8") as handle:
                json.dump(
                    {
                        "devices": {
                            RIVAL5: {"restoreOnConnect": True, "last": {"logo_color": "#00ff00"}},
                            "1038:1724": {"restoreOnConnect": False, "last": {}},
                        }
                    },
                    handle,
                )
            os.environ["RIVALSTUDIO_DEMO"] = RIVAL5
            stderr, sys.stderr = sys.stderr, open(os.devnull, "w")
            try:
                with Recorder() as recorder:
                    self.assertEqual(bridge.restore_from_file(path), 0)
                self.assertEqual(bridge.restore_from_file(os.path.join(folder, "missing.json")), 0)
            finally:
                sys.stderr.close()
                sys.stderr = stderr
                os.environ.pop("RIVALSTUDIO_DEMO", None)
        self.assertEqual(len(recorder.reports), 1)


class CombinationTest(unittest.TestCase):
    """Several keys on one button: only where the firmware is known to take them."""

    RIVAL5 = (0x1038, 0x183C)

    def mapping(self, key, **changes):
        value = defaults(describe(key))["buttons_mapping"]
        return {"layout": value["layout"], "map": dict(value["map"], **changes)}

    def slot(self, reports, index):
        (kind, data), = [r for r in reports if r[1][1] == 0x2A]
        packet = data[2:]  # report id, command
        return list(packet[index * 5 : index * 5 + 5])

    def test_only_known_models_offer_combinations(self):
        for key in ALL_MODELS:
            for setting in describe(key)["settings"]:
                if setting["kind"] != "buttons":
                    continue
                family = describe(key)["device"]["family"]
                expected = 4 if family == "rival5" else 1
                self.assertEqual(setting["maxKeys"], expected, device_id(key))

    def test_slot_holds_every_key_modifiers_first(self):
        values = {"buttons_mapping": self.mapping(self.RIVAL5, button8="F9+LeftShift+lctrl")}
        with Recorder() as recorder:
            result = bridge.handle(
                "apply", {"device": device_id(self.RIVAL5), "values": values, "save": False}
            )
        self.assertEqual(result["errors"], [])
        self.assertEqual(result["applied"], ["buttons_mapping"])
        # Exactly what was checked on a real Rival 5: keyboard, Ctrl, Shift, F9.
        self.assertEqual(self.slot(recorder.reports, 7), [0x51, 0xE0, 0xE1, 0x42, 0x00])
        # Every other button is what rivalcfg itself writes.
        self.assertEqual(self.slot(recorder.reports, 0), [0x01, 0, 0, 0, 0])
        self.assertEqual(self.slot(recorder.reports, 8), [0x30, 0, 0, 0, 0])

    def test_round_trips_through_saved_settings(self):
        schema = next(s for s in describe(self.RIVAL5)["settings"] if s["kind"] == "buttons")
        text = bridge._format(schema, self.mapping(self.RIVAL5, button4="leftalt+leftctrl+a"))
        self.assertIn("button4=leftctrl+leftalt+a", text)
        self.assertEqual(bridge._normalize(schema, text)["map"]["button4"], "leftctrl+leftalt+a")
        # A key whose own name ends in "+" is still one key.
        self.assertEqual(bridge._split_combo("leftctrl+keypad+"), ["leftctrl", "keypad+"])
        self.assertFalse(bridge._is_combo("keypad+"))

    def test_rejects_what_the_mouse_cannot_send(self):
        def errors(key, action):
            values = {"buttons_mapping": self.mapping(key, button4=action)}
            with Recorder() as recorder:
                result = bridge.handle(
                    "apply", {"device": device_id(key), "values": values, "save": False}
                )
            self.assertEqual(recorder.reports, [])
            return result["errors"]

        self.assertTrue(errors(self.RIVAL5, "leftctrl+leftshift+leftalt+a+b"))  # five keys
        self.assertTrue(errors(self.RIVAL5, "leftctrl+playpause"))  # not a keyboard key
        self.assertTrue(errors(self.RIVAL5, "leftctrl+button2"))
        self.assertTrue(errors((0x1038, 0x1724), "leftctrl+a"))  # Rival 600: untested model

    def test_untested_models_on_request(self):
        rival600 = (0x1038, 0x1724)
        buttons = lambda: next(s for s in describe(rival600)["settings"] if s["kind"] == "buttons")
        self.assertEqual(buttons()["maxKeys"], 1)
        bridge.handle("options", {"untestedCombos": True})
        try:
            self.assertEqual(buttons()["maxKeys"], 4)
            values = {"buttons_mapping": self.mapping(rival600, button4="leftctrl+a")}
            with Recorder() as recorder:
                result = bridge.handle(
                    "apply", {"device": device_id(rival600), "values": values, "save": False}
                )
            self.assertEqual(result["errors"], [])
            self.assertTrue(any([0x51, 0xE0, 0x04] == list(r[1])[i : i + 3]
                                for r in recorder.reports for i in range(len(r[1]))))
            # The Rival 5 keeps its own, checked limit.
            schema = next(s for s in describe(self.RIVAL5)["settings"] if s["kind"] == "buttons")
            self.assertEqual(schema["maxKeys"], 4)
        finally:
            bridge.handle("options", {"untestedCombos": False})
        self.assertEqual(buttons()["maxKeys"], 1)

    def test_has_no_rivalcfg_command(self):
        values = {"buttons_mapping": self.mapping(self.RIVAL5, button4="leftctrl+a")}
        command = bridge.handle(
            "command", {"device": device_id(self.RIVAL5), "values": values, "save": True}
        )
        self.assertEqual([error["name"] for error in command["errors"]], ["buttons_mapping"])


class CliEquivalenceTest(unittest.TestCase):
    """The GUI path must send exactly the bytes the rivalcfg CLI would."""

    def assert_same_bytes(self, key, values, save):
        command = bridge.handle(
            "command", {"device": device_id(key), "values": values, "save": save}
        )
        self.assertEqual(command["errors"], [])
        self.assertEqual(command["argv"][0], "rivalcfg")

        with Recorder() as from_cli:
            run_rivalcfg_cli(key, command["argv"][1:])
        with Recorder() as from_bridge:
            result = bridge.handle(
                "apply", {"device": device_id(key), "values": values, "save": save}
            )
        self.assertEqual(result["errors"], [])
        self.assertTrue(from_cli.reports, "the CLI sent nothing")
        self.assertEqual(from_bridge.reports, from_cli.reports)

    def test_defaults_on_every_model(self):
        for key in ALL_MODELS:
            for save in (False, True):
                with self.subTest(device=device_id(key), save=save):
                    self.assert_same_bytes(key, defaults(describe(key)), save)

    def test_edited_values_on_rival5(self):
        values = {
            "sensitivity": [800, 1600, 3200],
            "polling_rate": "500",
            "wheel_color": "#00ff00",
            "z2_color": "#0000ff",
            "logo_color": "#ff00ff",
            "reactive_color": None,
            "led_brightness": "50",
            "buttons_mapping": {
                "layout": "qwerty",
                "map": {
                    "button1": "button1",
                    "button4": "volumedown",
                    "button5": "volumeup",
                    "button6": "semicolon",
                    "button7": "f13",
                    "button8": "leftctrl",
                    "button9": "dpi",
                },
            },
            "rainbow_effect": True,
            "default_lighting": "off",
        }
        self.assert_same_bytes((0x1038, 0x183C), values, save=True)

    def test_gradient_on_rival600(self):
        values = {
            "logo_color": {
                "kind": "gradient",
                "duration": 2500,
                "stops": [
                    {"pos": 0, "color": "#ff0000"},
                    {"pos": 50, "color": "#00ff00"},
                    {"pos": 80, "color": "#0000ff"},
                ],
            },
            "wheel_color": {"kind": "solid", "color": "#123456"},
        }
        self.assert_same_bytes((0x1038, 0x1724), values, save=False)

    def test_xy_dpi_on_rival3_gen2(self):
        values = {"sensitivity": [{"x": 800, "y": 1000}, {"x": 1600, "y": 1600}]}
        self.assert_same_bytes((0x1038, 0x1870), values, save=False)


class ServeTest(unittest.TestCase):
    """The long-lived mode: one JSON object per line, nothing else on stdout."""

    def setUp(self):
        env = dict(os.environ, RIVALSTUDIO_DEMO=RIVAL5, PYTHONUNBUFFERED="1")
        self.process = subprocess.Popen(
            [sys.executable, BRIDGE_PATH, "serve"],
            stdin=subprocess.PIPE,
            stdout=subprocess.PIPE,
            stderr=subprocess.DEVNULL,
            env=env,
            text=True,
        )

    def tearDown(self):
        self.process.stdin.close()
        self.process.wait(timeout=5)
        self.process.stdout.close()

    def request(self, request_id, method, params=None):
        self.process.stdin.write(
            json.dumps({"id": request_id, "method": method, "params": params or {}}) + "\n"
        )
        self.process.stdin.flush()
        while True:
            message = json.loads(self.process.stdout.readline())
            if message.get("id") == request_id:
                return message

    def test_requests_and_events(self):
        first = json.loads(self.process.stdout.readline())
        self.assertEqual(first["event"], "devices")
        self.assertEqual([d["id"] for d in first["devices"]], [RIVAL5])
        self.assertTrue(first["devices"][0]["simulated"])

        hello = self.request(1, "hello")
        self.assertTrue(hello["ok"])
        self.assertTrue(hello["result"]["dryRun"])

        applied = self.request(
            2, "apply", {"device": RIVAL5, "values": {"wheel_color": "#00ff00"}, "save": False}
        )
        self.assertEqual(applied["result"]["applied"], ["wheel_color"])

        missing = self.request(3, "no_such_method")
        self.assertFalse(missing["ok"])
        self.assertEqual(missing["error"]["code"], "UNKNOWN_METHOD")

    def test_garbage_line_gets_an_error_and_the_bridge_survives(self):
        self.process.stdout.readline()  # initial devices event
        self.process.stdin.write("this is not json\n")
        self.process.stdin.flush()
        error = json.loads(self.process.stdout.readline())
        self.assertEqual(error["error"]["code"], "INVALID_REQUEST")
        self.assertTrue(self.request(7, "devices")["ok"])


class CallTest(unittest.TestCase):
    def test_one_shot(self):
        completed = subprocess.run(
            [sys.executable, BRIDGE_PATH, "call", "describe", json.dumps({"device": RIVAL5})],
            capture_output=True,
            text=True,
            env=dict(os.environ),
            timeout=20,
        )
        self.assertEqual(completed.returncode, 0)
        lines = completed.stdout.strip().splitlines()
        self.assertEqual(len(lines), 1)
        self.assertEqual(json.loads(lines[0])["result"]["device"]["id"], RIVAL5)

    def test_one_shot_failure_exit_code(self):
        completed = subprocess.run(
            [sys.executable, BRIDGE_PATH, "call", "describe", json.dumps({"device": "1038:ffff"})],
            capture_output=True,
            text=True,
            env=dict(os.environ),
            timeout=20,
        )
        self.assertEqual(completed.returncode, 1)
        self.assertEqual(json.loads(completed.stdout)["error"]["code"], "UNSUPPORTED_DEVICE")


if __name__ == "__main__":
    unittest.main()
