"use client";

import { storefrontProducts } from "@/lib/storefront";
import { useEffect, useState } from "react";
import { THEME, API_BASE_URL } from "./constants";
import Hero from "../components/Hero";
import CategorySection from "../components/CategorySection";
import CategoryStrip from "../components/CategoryStrip";
import AboutTeaser from "../components/AboutTeaser";
import FeatureSplit from "../components/FeatureSplit";
import MapSection from "../components/MapSection";
import GoldInvestmentTeaser from "../components/GoldInvestmentTeaser";

interface Category {
  _id: string;
  name: string;
  slug: string;
}

interface Product {
  _id: string;
  name: string;
  sku: string;
  images: string[];
  net_weight: number;
  metal_type: string;
  purity: string;
  description?: string;
}

export default function LandingPage() {
  const [categories, setCategories] = useState<Category[]>([]);
  const [productsByCategory, setProductsByCategory] = useState<Record<string, Product[]>>({});
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    async function fetchData() {
      try {
        const catRes = await fetch(`${API_BASE_URL}/categories`);
        const catData = await catRes.json();
        const cats: Category[] = Array.isArray(catData) ? catData : (catData.data || []);
        
        const filteredCats = cats.filter(c => (c as any).is_active !== false);
        setCategories(filteredCats);

        const productPromises = filteredCats.map(async (cat) => {
          const prodRes = await fetch(`${API_BASE_URL}/products?category_id=${cat._id}&limit=3&online_only=true`);
          const prodData = await prodRes.json();
          return { categoryId: cat._id, products: storefrontProducts<any>(prodData.data || []) };
        });

        const allProducts = await Promise.all(productPromises);
        const productMap: Record<string, Product[]> = {};
        allProducts.forEach(({ categoryId, products }) => {
          productMap[categoryId] = products;
        });
        setProductsByCategory(productMap);
      } catch (error) {
        console.error("Error fetching landing page data:", error);
      } finally {
        setLoading(false);
      }
    }

    fetchData();
  }, []);

  return (
    <div style={{ backgroundColor: THEME.colors.background, color: THEME.colors.text }} className="min-h-screen">
      <main>
        {/* Full Bleed Hero */}
        <Hero />

        {/* Small image-style category shortcuts */}
        <CategoryStrip
          categories={categories.map((c) => ({ ...c, image_url: (c as any).image_url, fallbackImage: productsByCategory[c._id]?.[0]?.images?.[0] }))}
        />

        {/* Dynamic Product Catalog */}
        <section id="collections" className="py-20 px-6 lg:px-12">
          <div className="max-w-[1440px] mx-auto">
            {!loading && categories.filter((c) => (productsByCategory[c._id]?.length ?? 0) > 0).map((category, catIndex) => (
              <div key={category._id} className={catIndex > 0 ? "mt-32" : "mt-12"}>
                <CategorySection 
                  category={category} 
                  products={productsByCategory[category._id] || []} 
                  index={catIndex} 
                />
              </div>
            ))}

            {loading && (
              <div className="py-20 text-center uppercase tracking-widest text-xs animate-pulse opacity-50">
                Refining The Collection...
              </div>
            )}
          </div>
        </section>

        {/* Gold Investment Promo Section */}
        <GoldInvestmentTeaser />

        {/* About Section Teaser */}
        <AboutTeaser />

        {/* Feature Split Section */}
        <FeatureSplit />

        {/* Location Section */}
        <MapSection />
      </main>
    </div>
  );
}
