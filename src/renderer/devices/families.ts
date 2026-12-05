/**
 * What each mouse family looks like, for the shared drawing.
 *
 * Button places come from two things only: the usual meaning of buttons 1–5,
 * and which button rivalcfg sets to "DPI" by default. Where neither settles
 * it, the button is left out here and the drawing lists it underneath.
 */
import type { Drawing, Spot, ZoneSpot } from './MouseDrawing'

type Buttons = Record<string, Spot>
type Zones = Record<string, readonly ZoneSpot[]>

const FIVE: Buttons = {
  button1: 'left',
  button2: 'right',
  button3: 'wheel',
  button4: 'sideL1',
  button5: 'sideL2',
}
const SIX: Buttons = { ...FIVE, button6: 'top1' }
const BANDS: Zones = { z1_color: ['band1'], z2_color: ['band2'], z3_color: ['band3'] }
const LOGO_WHEEL: Zones = { logo_color: ['logo'], wheel_color: ['wheel'] }

function aerox3(name: string, wired: boolean): Drawing {
  return {
    name,
    shape: 'ambi',
    wired,
    holes: true,
    bands: [172, 388],
    sides: { left: 2, right: 0 },
    tops: 1,
    buttons: SIX,
    zones: BANDS,
  }
}
/** Buttons 7–9 are the extra side controls; rivalcfg does not say which is which. */
function aerox5(name: string, wired: boolean): Drawing {
  return { ...aerox3(name, wired), shape: 'ergo' }
}
function aerox9(name: string, wired: boolean): Drawing {
  return { ...aerox3(name, wired), shape: 'ergo', wing: true, sides: { left: 0, right: 0 } }
}
function prime(name: string, wired = true): Drawing {
  return {
    name,
    shape: 'ergo',
    wired,
    sides: { left: 2, right: 0 },
    tops: 0,
    // The Prime's sixth button is on the underside.
    buttons: { ...FIVE, button6: 'under' },
    zones: { color: ['wheel'] },
  }
}
function rival3(name: string, wired: boolean): Drawing {
  return {
    name,
    shape: 'ambi',
    wired,
    bands: [214, 400],
    sides: { left: 2, right: 0 },
    tops: 1,
    buttons: SIX,
    zones: { ...BANDS, logo_color: ['logo'] },
  }
}
function small(name: string, zones: Zones, sides = 2): Drawing {
  return {
    name,
    shape: 'ambi',
    wired: true,
    sides: { left: sides, right: 0 },
    tops: 1,
    buttons: {},
    zones,
  }
}
function ergo(name: string, zones: Zones, buttons: Buttons = SIX): Drawing {
  return {
    name,
    shape: 'ergo',
    wired: true,
    sides: { left: 2, right: 0 },
    tops: 1,
    buttons,
    zones,
  }
}
function sensei(name: string, zones: Zones): Drawing {
  return {
    name,
    shape: 'ambi',
    wired: true,
    sides: { left: 2, right: 2 },
    tops: 1,
    buttons: { ...FIVE, button6: 'sideRpair', button7: 'sideRpair', button8: 'top1' },
    zones,
  }
}
function rival600(name: string, wired: boolean): Drawing {
  return {
    name,
    shape: 'ergo',
    wired,
    sides: { left: 3, right: 0 },
    tops: 1,
    strips: 3,
    buttons: { ...FIVE, button6: 'sideL3', button7: 'top1' },
    zones: {
      ...LOGO_WHEEL,
      z2_color: ['L1'],
      z4_color: ['L2'],
      z6_color: ['L3'],
      z3_color: ['R1'],
      z5_color: ['R2'],
      z7_color: ['R3'],
    },
  }
}

export const DRAWINGS: Record<string, Drawing> = {
  aerox3: aerox3('Aerox 3', true),
  aerox3_wireless_wired: aerox3('Aerox 3 Wireless', true),
  aerox3_wireless_wireless: aerox3('Aerox 3 Wireless', false),
  aerox5: aerox5('Aerox 5', true),
  aerox5_wireless_wired: aerox5('Aerox 5 Wireless', true),
  aerox5_wireless_wireless: aerox5('Aerox 5 Wireless', false),
  aerox9_wireless_wired: aerox9('Aerox 9 Wireless', true),
  aerox9_wireless_wireless: aerox9('Aerox 9 Wireless', false),
  kanav2: { ...small('Kana v2', {}, 1), sides: { left: 1, right: 1 } },
  kinzuv2: small('Kinzu v2', {}, 0),
  prime: prime('Prime'),
  prime_mini: prime('Prime Mini'),
  prime_plus: prime('Prime+'),
  prime_wireless_wired: prime('Prime Wireless'),
  prime_wireless_wireless: prime('Prime Wireless', false),
  rival3: rival3('Rival 3', true),
  rival3_gen2: rival3('Rival 3 Gen 2', true),
  rival3_wireless: rival3('Rival 3 Wireless', false),
  rival3_wireless_gen2: rival3('Rival 3 Wireless Gen 2', false),
  rival95: small('Rival 95', {}),
  rival100: small('Rival 100', { color: ['logo'] }),
  rival110: small('Rival 110', { color: ['logo', 'wheel'] }),
  rival300: ergo('Rival 300', LOGO_WHEEL),
  rival300s: ergo('Rival 300S', { color: ['logo', 'wheel'] }, {}),
  rival310: ergo('Rival 310', LOGO_WHEEL),
  rival500: {
    ...ergo('Rival 500', LOGO_WHEEL, {
      button1: 'left',
      button2: 'right',
      button3: 'wheel',
      button10: 'top1',
      tiltleft: 'tiltL',
      tiltright: 'tiltR',
    }),
    wing: true,
  },
  rival600: rival600('Rival 600', true),
  rival650: rival600('Rival 650 Wireless', false),
  rival700: ergo('Rival 700', LOGO_WHEEL, {}),
  sensei310: sensei('Sensei 310', LOGO_WHEEL),
  sensei_raw: sensei('Sensei [RAW]', {}),
  sensei_ten: sensei('Sensei TEN', LOGO_WHEEL),
}
