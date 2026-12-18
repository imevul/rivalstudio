/**
 * Everything that crosses a process boundary: bridge ⇄ core ⇄ renderer.
 *
 * The bridge (Python) is the only code that knows rivalcfg. What it sends is
 * validated here before the rest of the app sees it.
 */
import { z } from 'zod'

export const PROTOCOL_VERSION = 1

// ───────────────────────────── devices ──────────────────────────────

export const DeviceSchema = z.object({
  /** `vid:pid`, lowercase hex — e.g. `1038:183c`. */
  id: z.string(),
  vendorId: z.number(),
  productId: z.number(),
  name: z.string(),
  /** rivalcfg's module name for the family, e.g. `rival5`. Picks the illustration. */
  family: z.string(),
  familyName: z.string(),
  simulated: z.boolean(),
})
export type Device = z.infer<typeof DeviceSchema>

// ───────────────────────────── values ───────────────────────────────

const HexColor = z.string().regex(/^#[0-9a-f]{6}$/)

export const GradientValueSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('solid'), color: HexColor }),
  z.object({
    kind: z.literal('gradient'),
    duration: z.number(),
    stops: z.array(z.object({ pos: z.number(), color: HexColor })),
  }),
])
export type GradientValue = z.infer<typeof GradientValueSchema>

export const ButtonsValueSchema = z.object({
  layout: z.string(),
  /**
   * button id → action id (`button1`, `disabled`, `dpi`, a key id, a media key id),
   * or several key ids joined with `+` for a key combination.
   */
  map: z.record(z.string(), z.string()),
})
export type ButtonsValue = z.infer<typeof ButtonsValueSchema>

export const DpiXySchema = z.object({ x: z.number(), y: z.number() })
export type DpiXy = z.infer<typeof DpiXySchema>

/** A setting value in canonical form. The bridge turns it into rivalcfg syntax. */
export type SettingValue =
  | string
  | number
  | boolean
  | null
  | number[]
  | DpiXy[]
  | GradientValue
  | ButtonsValue
export type SettingValues = Record<string, SettingValue>

const AnyValue = z.custom<SettingValue>(() => true)

// ───────────────────────────── settings ─────────────────────────────

const base = {
  name: z.string(),
  label: z.string(),
  description: z.string(),
  /** rivalcfg's command line flags for this setting, short ones first. */
  cli: z.array(z.string()),
  /** rivalcfg's own value type name. */
  valueType: z.string(),
}

const ChoiceSetting = z.object({
  ...base,
  kind: z.literal('choice'),
  options: z.array(z.string()),
  numeric: z.boolean(),
  default: z.string(),
})
const RangeSetting = z.object({
  ...base,
  kind: z.literal('range'),
  min: z.number(),
  max: z.number(),
  step: z.number(),
  allowed: z.array(z.number()).optional(),
  default: z.number(),
})
const dpiShape = {
  maxPresets: z.number(),
  min: z.number(),
  max: z.number(),
  step: z.number(),
  allowed: z.array(z.number()).optional(),
}
const DpiSetting = z.object({
  ...base,
  ...dpiShape,
  kind: z.literal('dpi'),
  default: z.array(z.number()),
})
const DpiXySetting = z.object({
  ...base,
  ...dpiShape,
  kind: z.literal('dpi_xy'),
  default: z.array(DpiXySchema),
})
const ColorSetting = z.object({ ...base, kind: z.literal('color'), default: HexColor })
const ReactiveColorSetting = z.object({
  ...base,
  kind: z.literal('reactive_color'),
  /** `null` means the effect is off. */
  default: HexColor.nullable(),
})
const GradientSetting = z.object({
  ...base,
  kind: z.literal('gradient'),
  maxStops: z.number(),
  default: GradientValueSchema,
})
const ButtonInfo = z.object({
  id: z.string(),
  label: z.string(),
  default: z.string(),
  /** Whether another button can be mapped to act as this one. */
  targetable: z.boolean(),
})
const ButtonsSetting = z.object({
  ...base,
  kind: z.literal('buttons'),
  buttons: z.array(ButtonInfo),
  /** Extra actions the model supports, e.g. `disabled`, `dpi`. */
  special: z.array(z.string()),
  layouts: z.array(z.string()),
  multimedia: z.boolean(),
  /** How many keys one button can send together; 1 means no key combinations. */
  maxKeys: z.number().int().min(1).default(1),
  default: ButtonsValueSchema,
})
const ActionSetting = z.object({ ...base, kind: z.literal('action') })
/** A value type this app has no editor for: edited as rivalcfg's raw text. */
const RawSetting = z.object({ ...base, kind: z.literal('raw'), default: AnyValue.optional() })

export const SettingSchema = z.discriminatedUnion('kind', [
  ChoiceSetting,
  RangeSetting,
  DpiSetting,
  DpiXySetting,
  ColorSetting,
  ReactiveColorSetting,
  GradientSetting,
  ButtonsSetting,
  ActionSetting,
  RawSetting,
])
export type Setting = z.infer<typeof SettingSchema>
export type SettingKind = Setting['kind']
export type SettingOf<K extends SettingKind> = Extract<Setting, { kind: K }>
export type ButtonsSettingInfo = SettingOf<'buttons'>

// ───────────────────────────── responses ────────────────────────────

const KeyInfo = z.object({
  id: z.string(),
  label: z.string(),
  /** USB HID usage code. */
  code: z.number(),
})
export type KeyInfo = z.infer<typeof KeyInfo>

export const HelloSchema = z.object({
  protocol: z.number(),
  bridge: z.string(),
  rivalcfg: z.object({ version: z.string(), path: z.string() }),
  python: z.object({ version: z.string(), executable: z.string() }),
  platform: z.string(),
  dryRun: z.boolean(),
  udev: z
    .object({
      installed: z.boolean(),
      upToDate: z.boolean(),
      rulesPath: z.string(),
      fixCommand: z.string(),
    })
    .nullable(),
  modelCount: z.number(),
  keys: z.object({
    layouts: z.record(z.string(), z.array(KeyInfo)),
    multimedia: z.array(KeyInfo),
  }),
  namedColors: z.record(z.string(), z.string()),
})
export type Hello = z.infer<typeof HelloSchema>

export const DevicesSchema = z.object({ devices: z.array(DeviceSchema) })
export const CatalogSchema = z.object({ models: z.array(DeviceSchema) })

export const DescriptionSchema = z.object({
  device: DeviceSchema,
  capabilities: z.object({ battery: z.boolean(), firmware: z.boolean(), save: z.boolean() }),
  settings: z.array(SettingSchema),
  saved: z.object({
    /** `file`: what rivalcfg last saved. `defaults`: nothing saved yet. */
    source: z.enum(['file', 'defaults']),
    path: z.string().nullable(),
    values: z.record(z.string(), AnyValue),
    /** Stored values the bridge could not interpret (name → raw text). */
    unparsed: z.record(z.string(), z.unknown()),
    problem: z.string().nullable(),
  }),
})
export type Description = z.infer<typeof DescriptionSchema>

const SettingError = z.object({ name: z.string(), message: z.string() })
export type SettingError = z.infer<typeof SettingError>

export const ApplyResultSchema = z.object({
  applied: z.array(z.string()),
  errors: z.array(SettingError),
  saved: z.boolean(),
})
export type ApplyResult = z.infer<typeof ApplyResultSchema>

export const CommandResultSchema = z.object({
  argv: z.array(z.string()),
  errors: z.array(SettingError),
})
export type CommandResult = z.infer<typeof CommandResultSchema>

export const ResetResultSchema = z.object({ saved: z.boolean() })

export const StatusSchema = z.object({
  battery: z.object({ level: z.number(), charging: z.boolean().nullable() }).nullable(),
  firmware: z.string().nullable(),
})
export type Status = z.infer<typeof StatusSchema>

// ───────────────────────────── profiles ─────────────────────────────

export const ProfileSchema = z.object({
  id: z.string(),
  name: z.string().min(1).max(60),
  values: z.record(z.string(), AnyValue),
  updatedAt: z.string(),
})
export type Profile = z.infer<typeof ProfileSchema>

export const ProfilesStateSchema = z.object({
  profiles: z.array(ProfileSchema),
  activeId: z.string().nullable(),
  /** Re-send lighting whenever this mouse connects. */
  restoreOnConnect: z.boolean(),
  /** Everything the app last sent to this mouse, saved or not. */
  last: z.record(z.string(), AnyValue),
  /** Whether profiles are written to disk (not for simulated mice). */
  persistent: z.boolean(),
  autostart: z.object({ supported: z.boolean(), enabled: z.boolean() }),
})
export type ProfilesState = z.infer<typeof ProfilesStateSchema>

// ───────────────────────── renderer ⇄ core ──────────────────────────

/** One interpreter the app tried while looking for rivalcfg. */
export interface Attempt {
  python: string
  source: string
  outcome: string
}

/** Preferences of the app itself (not of a mouse). */
export const AppSettingsSchema = z.object({
  /** Keep running with a tray icon when the window is closed. */
  background: z.boolean().default(false),
  /** Start at login, straight into the tray. */
  startHidden: z.boolean().default(false),
  /** Keep every light zone on the desktop's accent colour. */
  accentSync: z.boolean().default(false),
  /** Show a desktop notification when a profile is switched from outside the window. */
  notifySwitch: z.boolean().default(true),
  /** Offer key combinations on mice where nobody has checked that they work. */
  untestedCombos: z.boolean().default(false),
})
export type AppSettings = z.infer<typeof AppSettingsSchema>

export interface AppState {
  settings: AppSettings
  /** The desktop's accent colour, when it can be read. */
  accent: { available: boolean; color: string | null }
  /** What the shell this runs in can do. A browser tab can do neither. */
  shell: {
    tray: boolean
    loginStart: boolean
    /** The command that starts this app, for the profile-switching commands; `null` in a browser. */
    launch: string | null
  }
}

export const DEFAULT_APP_STATE: AppState = {
  settings: {
    background: false,
    startHidden: false,
    accentSync: false,
    notifySwitch: true,
    untestedCombos: false,
  },
  accent: { available: false, color: null },
  shell: { tray: false, loginStart: false, launch: null },
}

/** Something the core sent to a mouse on its own: the accent colour, or a profile from the tray. */
export interface ExternalApply {
  /** Goes up by one each time, so a page can tell a new one from one it has seen. */
  seq: number
  device: string
  values: SettingValues
  /** The profile that was sent, or `null` for a colour sync. */
  profileId: string | null
}

interface ServiceCommon {
  app: AppState
  external: ExternalApply | null
}

/** What the core knows right now. Pushed to the renderer on every change. */
export type ServiceState = ServicePhase & ServiceCommon

export type ServicePhase =
  | { phase: 'starting' }
  | {
      phase: 'ready'
      hello: Hello
      devices: Device[]
      /** Device id being simulated, or `null` when talking to real hardware. */
      demo: string | null
    }
  | {
      phase: 'no-rivalcfg'
      attempts: Attempt[]
      /** A rivalcfg executable exists but ships no importable library. */
      standalone: string | null
      platform: string
    }
  | { phase: 'failed'; message: string; detail: string | null }

const DeviceParam = z.object({ device: z.string().regex(/^[0-9a-f]{4}:[0-9a-f]{4}$/) })
const ValuesParam = DeviceParam.extend({
  values: z.record(z.string(), AnyValue),
  save: z.boolean(),
})

/** The fixed list of things a renderer may ask for. Nothing else is reachable. */
export const ProfileStepParams = z.object({
  device: z.string().optional(),
  direction: z.enum(['next', 'previous']).optional(),
  name: z.string().optional(),
})
export type ProfileStep = z.infer<typeof ProfileStepParams>

export const ProfileStepResultSchema = z.object({
  /** Mice that are now on another profile. */
  switched: z.array(z.object({ device: z.string(), mouse: z.string(), profile: z.string() })),
  /** Why a mouse was left as it was, in words. */
  problems: z.array(z.string()),
})
export type ProfileStepResult = z.infer<typeof ProfileStepResultSchema>

export const Operations = {
  state: { params: z.object({}), result: z.custom<ServiceState>(() => true) },
  retry: { params: z.object({}), result: z.null() },
  setDemo: {
    params: z.object({ device: DeviceParam.shape.device.nullable() }),
    result: z.null(),
  },
  catalog: { params: z.object({}), result: CatalogSchema },
  describe: { params: DeviceParam, result: DescriptionSchema },
  status: { params: DeviceParam, result: StatusSchema },
  apply: { params: ValuesParam, result: ApplyResultSchema },
  command: { params: ValuesParam, result: CommandResultSchema },
  reset: { params: DeviceParam.extend({ save: z.boolean() }), result: ResetResultSchema },
  profiles: { params: DeviceParam, result: ProfilesStateSchema },
  profileSave: {
    params: DeviceParam.extend({
      id: z.string().optional(),
      name: z.string().min(1).max(60),
      values: z.record(z.string(), AnyValue),
    }),
    result: ProfilesStateSchema,
  },
  profileDelete: { params: DeviceParam.extend({ id: z.string() }), result: ProfilesStateSchema },
  profileActivate: {
    params: DeviceParam.extend({ id: z.string().nullable() }),
    result: ProfilesStateSchema,
  },
  setRestore: { params: DeviceParam.extend({ enabled: z.boolean() }), result: ProfilesStateSchema },
  setAutostart: {
    params: DeviceParam.extend({ enabled: z.boolean() }),
    result: ProfilesStateSchema,
  },
  /** Sends a whole stored profile to the mouse, without saving it there. */
  profileApply: { params: DeviceParam.extend({ id: z.string() }), result: ProfilesStateSchema },
  /**
   * Moves every connected mouse (or one) to its next or previous profile, or to the one
   * with this name. Sent unsaved, like picking a profile in the tray.
   */
  profileStep: { params: ProfileStepParams, result: ProfileStepResultSchema },
  /** Changes only the settings that are named. */
  setSettings: {
    params: z.object({
      background: z.boolean().optional(),
      startHidden: z.boolean().optional(),
      accentSync: z.boolean().optional(),
      notifySwitch: z.boolean().optional(),
      untestedCombos: z.boolean().optional(),
    }),
    result: z.null(),
  },
} as const

export type OperationName = keyof typeof Operations
export type OperationParams<N extends OperationName> = z.infer<(typeof Operations)[N]['params']>
export type OperationResult<N extends OperationName> = z.infer<(typeof Operations)[N]['result']>

export function isOperationName(name: unknown): name is OperationName {
  return typeof name === 'string' && Object.hasOwn(Operations, name)
}

/** An error with a stable code, safe to show to a person. */
export interface RemoteError {
  code: string
  message: string
  hint?: string
}

/** How a renderer reaches the core, whatever the shell (Electron IPC, WebSocket). */
export interface Transport {
  invoke<N extends OperationName>(name: N, params: OperationParams<N>): Promise<OperationResult<N>>
  /** Calls back on every state change. Returns a function that stops it. */
  subscribe(listener: (state: ServiceState) => void): () => void
}

export class BackendError extends Error {
  readonly code: string
  readonly hint: string | undefined
  constructor(error: RemoteError) {
    super(error.message)
    this.name = 'BackendError'
    this.code = error.code
    this.hint = error.hint
  }
  toJSON(): RemoteError {
    return { code: this.code, message: this.message, ...(this.hint ? { hint: this.hint } : {}) }
  }
}

export function toRemoteError(error: unknown): RemoteError {
  if (error instanceof BackendError) return error.toJSON()
  if (error instanceof z.ZodError) {
    return { code: 'INVALID_PARAMS', message: 'The request was not shaped as expected.' }
  }
  return { code: 'INTERNAL', message: error instanceof Error ? error.message : String(error) }
}
