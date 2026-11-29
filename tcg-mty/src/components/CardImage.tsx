/* eslint-disable @next/next/no-img-element */
export function CardImage({ src, alt, foil, className = "" }: { src: string; alt: string; foil?: boolean; className?: string }) {
  return (
    <div className={`relative aspect-[488/680] overflow-hidden rounded-[4.5%/3.2%] bg-panel-2 ${foil ? "foil" : ""} ${className}`}>
      <img src={src} alt={alt} loading="lazy" className="absolute inset-0 size-full object-cover" />
    </div>
  );
}
