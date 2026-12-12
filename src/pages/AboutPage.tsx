import { ArrowRight, CheckCircle2, ShieldCheck, Truck, Wrench } from 'lucide-react';
import aboutStudioImg from '../assets/images/about_hardware_studio_1795270483334.jpg';
import { useRouter } from '../context/RouterContext';
import { Button } from '../components/ui/Button';
import { Card } from '../components/ui/Card';
import { SafeImage } from '../components/ui/SafeImage';

const MISSION_VALUES = [
  {
    index: '01',
    title: 'Material Longevity Over Plastic Cycles',
    body: 'Every SactechMart desk tool, keyboard chassis, and dock is selected for machined aluminum rigidity, replaceable wear parts, and tactile permanence.',
  },
  {
    index: '02',
    title: 'Published Specifications, Zero Spec Inflation',
    body: 'We verify driver impedance, USB-C power delivery wattage, color rendering indices, and actual physical dimensions before adding any product to our catalog.',
  },
  {
    index: '03',
    title: 'Verified Ownership & Honest Feedback',
    body: 'Customer reviews on SactechMart are tied to verified order records so buyers read authentic performance notes from engineers, designers, and everyday builders.',
  },
  {
    index: '04',
    title: 'Direct Accountability After Checkout',
    body: 'Real order tracking, transparent inventory counts, and a 30-day hardware return standard mean you know what is in stock and who stands behind it.',
  },
];

const CUSTOMER_EXPECTATIONS = [
  {
    icon: ShieldCheck,
    title: '30-Day Hardware Warranty Returns',
    detail: 'Hassle-free evaluation and replacement window on all studio audio, keyboards, lighting, and docks.',
  },
  {
    icon: Truck,
    title: 'Free Standard Shipping Over ₦150',
    detail: 'Orders of ₦150 or more qualify automatically for free standard delivery; orders under ₦150 ship for a flat ₦12 fee.',
  },
  {
    icon: Wrench,
    title: 'Tested Workspace Compatibility',
    detail: 'USB-C PD, Thunderbolt 4, and QMK/VIA hardware tested across macOS, Windows, and Linux workstations.',
  },
  {
    icon: CheckCircle2,
    title: 'Real-Time Stock Accuracy',
    detail: 'Checkout validates live stock levels before confirming orders so items in your bag are genuinely ready to pack.',
  },
];

export function AboutPage() {
  const { navigate } = useRouter();

  return (
    <div className="bg-canvas">
      {/* Intro Hero Split */}
      <section className="border-b border-border bg-surface">
        <div className="mx-auto max-w-7xl px-4 py-12 sm:px-6 lg:px-8 lg:py-20">
          <div className="grid grid-cols-1 items-stretch gap-10 lg:grid-cols-12 lg:gap-12">
            <div className="flex flex-col justify-center space-y-6 lg:col-span-6">
              <p className="text-xs font-medium tracking-wide text-ink-muted">
                About SactechMart · Workspace Hardware Studio
              </p>
              <h1 className="text-3xl font-bold tracking-tight text-ink sm:text-4xl lg:text-[2.75rem] lg:leading-[1.12]">
                Purpose-built tools for quiet, dependable daily work.
              </h1>
              <p className="max-w-xl text-base leading-relaxed text-ink-secondary">
                SactechMart started with a practical frustration: modern desk setups were crowded
                with disposable plastic peripherals that rattled, throttled, or failed just past
                warranty. We built a focused storefront dedicated exclusively to durable acoustic,
                input, connectivity, lighting, and carry hardware.
              </p>
              <div className="flex flex-wrap items-center gap-3 pt-1">
                <Button
                  variant="primary"
                  size="md"
                  rightIcon={<ArrowRight className="h-4 w-4" />}
                  onClick={() => navigate('/shop')}
                >
                  Browse Hardware Catalog
                </Button>
                <Button variant="outline" size="md" onClick={() => navigate('/contact')}>
                  Contact Our Team
                </Button>
              </div>
            </div>

            <div className="lg:col-span-6">
              <div className="h-full min-h-[280px] overflow-hidden rounded-xl border border-border bg-surface-muted lg:min-h-[380px]">
                <SafeImage
                  src={aboutStudioImg}
                  alt="SactechMart hardware testing workbench with brushed aluminum audio hardware and mechanical keyboards"
                  className="h-full w-full object-cover"
                />
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Brand Story & Focus */}
      <section className="mx-auto max-w-7xl px-4 py-14 sm:px-6 lg:px-8 lg:py-20">
        <div className="grid grid-cols-1 gap-10 lg:grid-cols-12">
          <div className="lg:col-span-4">
            <p className="text-xs font-medium tracking-wide text-ink-muted">Our Story</p>
            <h2 className="mt-2 text-2xl font-semibold tracking-tight text-ink sm:text-3xl">
              Curated rather than crowded.
            </h2>
          </div>
          <div className="space-y-5 text-base leading-relaxed text-ink-secondary lg:col-span-8">
            <p>
              Instead of listing thousands of identical rebranded accessories, SactechMart focuses
              on five core workspace pillars: Studio Audio, Mechanical Keyboards, Connectivity Docks,
              Architectural Task Lighting, and Everyday Carry protection.
            </p>
            <p>
              Before a product reaches our storefront, we evaluate switch tolerances, chassis
              acoustics, thermal management under sustained Thunderbolt load, and color accuracy at
              real desk distances. Each item ships with clear specifications, real inventory counts,
              and direct post-purchase support.
            </p>
          </div>
        </div>
      </section>

      {/* Mission & Values */}
      <section className="border-y border-border bg-surface">
        <div className="mx-auto max-w-7xl px-4 py-14 sm:px-6 lg:px-8 lg:py-20">
          <div className="max-w-2xl">
            <p className="text-xs font-medium tracking-wide text-ink-muted">Mission & Values</p>
            <h2 className="mt-2 text-2xl font-semibold tracking-tight text-ink sm:text-3xl">
              Standards that guide every SKU we carry.
            </h2>
          </div>

          <div className="mt-10 grid grid-cols-1 gap-6 md:grid-cols-2">
            {MISSION_VALUES.map((item) => (
              <Card key={item.index} padding="md">
                <p className="font-mono text-xs font-medium text-accent">{item.index}</p>
                <h3 className="mt-2 text-lg font-semibold text-ink">{item.title}</h3>
                <p className="mt-2 text-sm leading-relaxed text-ink-secondary">{item.body}</p>
              </Card>
            ))}
          </div>
        </div>
      </section>

      {/* What Customers Can Expect */}
      <section className="mx-auto max-w-7xl px-4 py-14 sm:px-6 lg:px-8 lg:py-20">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
          <div className="max-w-2xl">
            <p className="text-xs font-medium tracking-wide text-ink-muted">Customer Commitments</p>
            <h2 className="mt-2 text-2xl font-semibold tracking-tight text-ink sm:text-3xl">
              What you can expect from SactechMart
            </h2>
          </div>
          <Button variant="outline" size="sm" onClick={() => navigate('/contact')}>
            Ask a Question
          </Button>
        </div>

        <div className="mt-10 grid grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-4">
          {CUSTOMER_EXPECTATIONS.map((item) => {
            const Icon = item.icon;
            return (
              <Card key={item.title} padding="md">
                <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-surface-muted text-ink">
                  <Icon className="h-5 w-5" aria-hidden="true" />
                </div>
                <h3 className="mt-4 text-base font-semibold text-ink">{item.title}</h3>
                <p className="mt-2 text-sm leading-relaxed text-ink-secondary">{item.detail}</p>
              </Card>
            );
          })}
        </div>
      </section>
    </div>
  );
}
