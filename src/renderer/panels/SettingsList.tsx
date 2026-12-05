import type { Setting } from '../../shared/protocol'
import { SettingRow } from '../widgets/fields'

/** Settings with no dedicated panel, drawn straight from rivalcfg's description of them. */
export function SettingsList(props: { settings: Setting[] }) {
  return (
    <section className="card px-3.5">
      {props.settings.map((setting) => (
        <SettingRow key={setting.name} setting={setting} />
      ))}
    </section>
  )
}
