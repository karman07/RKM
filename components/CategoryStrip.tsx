"use client";

import Link from "next/link";
import { optimizedSrc } from "../lib/img";
import { STATIC_BASE_URL } from "../app/constants";

interface StripCategory {
  _id: string;
  name: string;
  slug: string;
  image_url?: string;
  fallbackImage?: string;
}

const src = (u?: string) => {
  if (!u) return "";
  return optimizedSrc(/^https?:\/\//i.test(u) ? u : `${STATIC_BASE_URL}${u.startsWith("/") ? "" : "/"}${u}`, 256);
};

/** Small round image-style category shortcuts (Bluestone / Indriya style), shown right under the banner. */
export default function CategoryStrip({ categories }: { categories: StripCategory[] }) {
  if (categories.length === 0) return null;
  return (
    <section className="bg-white py-8 md:py-10 border-b" style={{ borderColor: "#F1E8D6" }}>
      <div className="max-w-[1440px] mx-auto">
        {/* The scroller runs edge to edge; the inner row has its own side padding and centres itself only when it fits,
            so nothing is clipped on the left (justify-center on an overflowing row hides the first items). */}
        <div className="overflow-x-auto scrollbar-hide">
         <div className="flex gap-5 md:gap-9 w-max mx-auto px-5 md:px-8">
          {categories.map((c) => {
            const img = src(c.image_url || c.fallbackImage);
            return (
              <Link key={c._id} href={`/products?category=${c.slug}`} className="group flex flex-col items-center gap-3 flex-shrink-0 w-20 md:w-28">
                <div className="w-20 h-20 md:w-28 md:h-28 rounded-full overflow-hidden border-2 border-[#EFE3C8] bg-[#FBF7F0] group-hover:border-[#B8975A] transition-colors">
                  {img ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={img} alt={c.name} loading="lazy" className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-500" />
                  ) : (
                    <div className="w-full h-full flex items-center justify-center font-serif text-2xl text-[#B8975A]">{c.name.charAt(0)}</div>
                  )}
                </div>
                <span className="text-[10px] md:text-[11px] font-semibold uppercase tracking-[0.12em] text-center text-[#5C0828] group-hover:text-[#B8975A] transition-colors">
                  {c.name}
                </span>
              </Link>
            );
          })}
         </div>
        </div>
      </div>
    </section>
  );
}
