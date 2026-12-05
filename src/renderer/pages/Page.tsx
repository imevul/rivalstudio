import type { ReactNode } from 'react'

/** The frame shared by the pages that are not the mouse editor. */
export function PageFrame(props: { title: string; intro?: string; children: ReactNode }) {
  return (
    <main className="min-h-0 flex-1 overflow-y-auto">
      <div className="mx-auto flex max-w-4xl flex-col gap-5 px-8 py-7">
        <header className="flex flex-col gap-1">
          <h1 className="font-semibold text-xl tracking-tight">{props.title}</h1>
          {props.intro && <p className="max-w-2xl text-muted">{props.intro}</p>}
        </header>
        {props.children}
      </div>
    </main>
  )
}

export function Section(props: { title: string; children: ReactNode; aside?: ReactNode }) {
  return (
    <section className="card flex flex-col gap-4 p-5">
      <div className="flex items-center justify-between gap-3">
        <h2 className="label">{props.title}</h2>
        {props.aside}
      </div>
      {props.children}
    </section>
  )
}

/** A name with a value that can be selected and copied. */
export function Facts(props: { rows: [name: string, value: ReactNode][] }) {
  return (
    <dl className="grid grid-cols-[11rem_1fr] gap-x-4 gap-y-2">
      {props.rows.map(([name, value]) => (
        <div key={name} className="contents">
          <dt className="text-muted">{name}</dt>
          <dd className="selectable min-w-0 break-words">{value}</dd>
        </div>
      ))}
    </dl>
  )
}
