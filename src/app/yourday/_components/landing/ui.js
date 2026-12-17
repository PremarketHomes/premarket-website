/** Small presentational pieces shared by the Your Day landing sections. No hooks. */

export function Eyebrow({ children, dark = false }) {
  return (
    <p className={`text-xs font-semibold uppercase tracking-[0.2em] ${dark ? 'text-(--yd-blue)' : 'text-(--yd-blue-ink)'}`}>{children}</p>
  );
}

export function SectionHeading({ id, eyebrow, title, intro, dark = false, center = false }) {
  return (
    <div className={center ? 'mx-auto max-w-2xl text-center' : 'max-w-2xl'}>
      <Eyebrow dark={dark}>{eyebrow}</Eyebrow>
      <h2 id={id} className={`mt-4 text-[2rem] leading-[1.12] font-semibold tracking-[-0.025em] text-balance sm:text-[2.6rem] ${dark ? 'text-white' : 'text-(--yd-navy)'}`}>
        {title}
      </h2>
      {intro && <p className={`mt-5 text-lg leading-relaxed ${dark ? 'text-white/80' : 'text-slate-600'}`}>{intro}</p>}
    </div>
  );
}
