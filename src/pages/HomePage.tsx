import React from 'react';
import { ArrowRight, CheckCircle2, ShieldCheck, Truck } from 'lucide-react';
import { CATEGORIES, HERO_IMAGE_URL } from '../data/seedCatalog';
import { useRouter } from '../context/RouterContext';
import { useStorefront } from '../context/StorefrontContext';
import { ProductCard } from '../components/product/ProductCard';
import { Button } from '../components/ui/Button';
import { SectionHeader } from '../components/ui/Card';
import { SafeImage } from '../components/ui/SafeImage';

export function HomePage() {
  const { navigate } = useRouter();
  const { products } = useStorefront();

  const featuredProducts = products.filter((p) => p.featured).slice(0, 3);

  return (
    <div>
      {/* Section 1: Storefront Hero */}
      <section className="border-b border-border bg-surface">
        <div className="mx-auto grid max-w-7xl grid-cols-1 items-stretch gap-8 px-4 py-10 sm:px-6 lg:grid-cols-12 lg:gap-12 lg:px-8 lg:py-16">
          <div className="flex flex-col justify-center space-y-6 lg:col-span-5">
            <p className="text-xs font-semibold uppercase tracking-wider text-accent">
              Workspace Hardware Collection
            </p>
            <h1 className="text-4xl font-bold tracking-tight text-ink sm:text-5xl lg:text-[3.25rem] lg:leading-[1.08]">
              Precision tools for focused daily work.
            </h1>
            <p className="max-w-lg text-base leading-relaxed text-ink-secondary sm:text-lg">
              Machined aluminum keyboards, reference studio audio, and single-cable Thunderbolt docks
              stocked with transparent availability.
            </p>
            <div className="flex flex-wrap items-center gap-3 pt-1">
              <Button
                variant="primary"
                size="lg"
                onClick={() => navigate('/shop')}
                rightIcon={<ArrowRight className="h-4 w-4" />}
              >
                Shop Collection
              </Button>
              <Button variant="outline" size="lg" onClick={() => navigate('/orders')}>
                Track an Order
              </Button>
            </div>
          </div>

          <div className="lg:col-span-7">
            <div className="aspect-[16/9] w-full overflow-hidden rounded-xl border border-border bg-surface-muted lg:h-full lg:aspect-auto lg:min-h-[380px]">
              <SafeImage
                src={HERO_IMAGE_URL}
                alt="SactechMart workspace featuring mechanical keyboard, Thunderbolt dock, mouse, and LED task lamp"
                fallbackTitle="SactechMart Workspace Hardware"
                loading="eager"
                className="h-full w-full object-cover"
              />
            </div>
          </div>
        </div>
      </section>

      {/* Section 2: Featured Collection */}
      <section className="mx-auto max-w-7xl px-4 py-14 sm:px-6 lg:px-8 lg:py-20">
        <SectionHeader
          eyebrow="Featured Hardware"
          title="Built for clean desks and reliable output"
          description="Every item lists live stock counts, full technical specifications, and verified customer reviews."
          action={
            <Button
              variant="outline"
              size="sm"
              onClick={() => navigate('/shop')}
              rightIcon={<ArrowRight className="h-4 w-4" />}
            >
              View all products
            </Button>
          }
        />

        <div className="mt-8 grid grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-3">
          {featuredProducts.map((product) => (
            <ProductCard key={product.id} product={product} />
          ))}
        </div>
      </section>

      {/* Section 3: Categories & Storefront Standards */}
      <section className="border-t border-border bg-surface">
        <div className="mx-auto max-w-7xl px-4 py-14 sm:px-6 lg:px-8 lg:py-18">
          <div className="grid grid-cols-1 gap-10 lg:grid-cols-12">
            <div className="space-y-4 lg:col-span-5">
              <p className="text-xs font-semibold uppercase tracking-wider text-ink-muted">
                Browse by Department
              </p>
              <h2 className="text-2xl font-semibold tracking-tight text-ink sm:text-3xl">
                Curated categories without catalog clutter.
              </h2>
              <p className="text-sm leading-relaxed text-ink-secondary sm:text-base">
                Shop directly as a guest or sign in to keep your cart, saved details, and order
                history synchronized across devices.
              </p>
              <div className="grid grid-cols-1 gap-4 pt-4 sm:grid-cols-3 lg:grid-cols-1">
                <div className="flex items-start gap-3">
                  <Truck className="mt-0.5 h-5 w-5 shrink-0 text-accent" aria-hidden="true" />
                  <div>
                    <p className="text-sm font-semibold text-ink">Guest & Member Checkout</p>
                    <p className="text-xs text-ink-secondary">
                      Complete purchases seamlessly with or without an account.
                    </p>
                  </div>
                </div>
                <div className="flex items-start gap-3">
                  <CheckCircle2
                    className="mt-0.5 h-5 w-5 shrink-0 text-success"
                    aria-hidden="true"
                  />
                  <div>
                    <p className="text-sm font-semibold text-ink">Verified Inventory</p>
                    <p className="text-xs text-ink-secondary">
                      Real-time stock validation before every order is confirmed.
                    </p>
                  </div>
                </div>
                <div className="flex items-start gap-3">
                  <ShieldCheck
                    className="mt-0.5 h-5 w-5 shrink-0 text-ink"
                    aria-hidden="true"
                  />
                  <div>
                    <p className="text-sm font-semibold text-ink">2-Year Hardware Warranty</p>
                    <p className="text-xs text-ink-secondary">
                      Direct replacement coverage on all anodized hardware.
                    </p>
                  </div>
                </div>
              </div>
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:col-span-7">
              {CATEGORIES.map((category) => (
                <a
                  key={category.id}
                  href={`/shop?category=${category.slug}`}
                  onClick={(e) => {
                    e.preventDefault();
                    navigate(`/shop?category=${category.slug}`);
                  }}
                  className="group flex flex-col justify-between rounded-xl border border-border bg-canvas p-5 transition-colors hover:border-border-strong hover:bg-surface"
                >
                  <div className="space-y-1.5">
                    <h3 className="text-base font-semibold text-ink group-hover:text-accent transition-colors">
                      {category.name}
                    </h3>
                    <p className="text-sm leading-relaxed text-ink-secondary">
                      {category.description}
                    </p>
                  </div>
                  <span className="mt-4 inline-flex items-center gap-1.5 text-xs font-semibold text-accent">
                    <span>Explore category</span>
                    <ArrowRight
                      className="h-3.5 w-3.5 transition-transform group-hover:translate-x-0.5"
                      aria-hidden="true"
                    />
                  </span>
                </a>
              ))}
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}
