-- ============================================================================
-- SactechMart Initial Catalog Seed Data (Idempotent)
-- Run after 0001_initial_schema.sql in Supabase SQL Editor.
-- ============================================================================

INSERT INTO public.categories (name, slug, description)
VALUES
  ('Studio Audio', 'audio', 'Reference wireless headphones and acoustic tools engineered for focused listening.'),
  ('Keyboards', 'keyboards', 'CNC-machined aluminum mechanical keyboards with tactile PBT keycaps.'),
  ('Connectivity', 'connectivity', 'Thunderbolt docks, USB-C hubs, and braided power delivery cables.'),
  ('Lighting', 'lighting', 'High-CRI architectural task lighting for low-glare desk ergonomics.'),
  ('Everyday Carry', 'carry', 'Structured weatherproof tech organizers and transit protection.')
ON CONFLICT (slug) DO UPDATE SET
  name = EXCLUDED.name,
  description = EXCLUDED.description;

INSERT INTO public.products (category_id, name, slug, description, price, compare_at_price, stock_quantity, sku, is_active)
SELECT
  c.id,
  p.name,
  p.slug,
  p.description,
  p.price,
  p.compare_at_price,
  p.stock_quantity,
  p.sku,
  true
FROM (
  VALUES
    (
      'audio',
      'Reference ANC Studio Headphones',
      'reference-anc-headphones',
      'Precision-tuned 40mm planar drivers paired with hybrid active noise cancellation. Built from bead-blasted aluminum and breathable acoustic weave for all-day studio sessions.',
      289.00::numeric(12,2),
      329.00::numeric(12,2),
      18,
      'STM-AUD-01'
    ),
    (
      'keyboards',
      'Alloy 75% Mechanical Keyboard',
      'cnc-75-mechanical-keyboard',
      'Machined from a solid block of 6063 aluminum with dual silicone acoustic dampening layers, dye-sub PBT keycaps, and QMK/VIA programmability.',
      215.00::numeric(12,2),
      NULL::numeric(12,2),
      11,
      'STM-KEY-75'
    ),
    (
      'connectivity',
      'Thunderbolt 11-Port Desk Dock',
      'thunderbolt-11-port-dock',
      'Consolidates displays, high-speed NVMe storage, SD UHS-II cards, and 2.5Gb Ethernet through one braided Thunderbolt cable wrapped in space-gray anodized aluminum.',
      185.00::numeric(12,2),
      219.00::numeric(12,2),
      4,
      'STM-CON-11'
    ),
    (
      'lighting',
      'Precision LED Task Lamp',
      'architectural-led-task-lamp',
      'Engineered with custom optical diffusers to illuminate your desk without casting screen glare. Features stepless rotary dimming and 2700K-5500K color temperature tuning.',
      165.00::numeric(12,2),
      195.00::numeric(12,2),
      14,
      'STM-LGT-04'
    ),
    (
      'carry',
      'Ballistic Tech Organizer Pouch',
      'ballistic-tech-organizer-pouch',
      'Self-standing everyday carry organizer built with water-repellent YKK AquaGuard zippers, elastic cable loops, and soft micro-fleece pockets for SSDs and adapters.',
      68.00::numeric(12,2),
      NULL::numeric(12,2),
      32,
      'STM-CRY-02'
    ),
    (
      'connectivity',
      'Compact 6-in-1 Travel Hub',
      'compact-usb-c-travel-hub',
      'Machined travel companion matching the Thunderbolt Desk Dock finish. Delivers reliable 4K 60Hz video output, dual USB-A 10Gbps ports, and SD/microSD slots.',
      74.00::numeric(12,2),
      89.00::numeric(12,2),
      0,
      'STM-CON-06'
    ),
    (
      'audio',
      'Acoustic Open-Back Monitor Headphones',
      'studio-open-back-headphones',
      'Open acoustic grille design eliminates internal resonance for natural soundstage width. Includes dual-entry braided OFC cable and replaceable velour pads.',
      345.00::numeric(12,2),
      NULL::numeric(12,2),
      3,
      'STM-AUD-07'
    ),
    (
      'keyboards',
      'Linear 65% Aluminum Keyboard',
      'low-profile-65-keyboard',
      'Compact 68-key mechanical layout engineered for travel and clean desks. Tri-mode connectivity with 4000mAh battery and CNC aluminum top frame.',
      179.00::numeric(12,2),
      199.00::numeric(12,2),
      22,
      'STM-KEY-65'
    ),
    (
      'lighting',
      'Asymmetric Monitor Light Bar',
      'monitor-light-bar-pro',
      'Asymmetric beam optics light your keyboard and notebooks without washing out display contrast. Attaches cleanly to flat or gently curved monitors.',
      118.00::numeric(12,2),
      NULL::numeric(12,2),
      9,
      'STM-LGT-09'
    ),
    (
      'carry',
      'Weatherproof 14" Tech Folio',
      'weatherproof-laptop-folio-14',
      'Tailored 14-inch laptop folio lined with high-density corner bumpers, soft microfiber interior, and an exterior zip pocket sized for hubs and cables.',
      58.00::numeric(12,2),
      72.00::numeric(12,2),
      2,
      'STM-CRY-14'
    )
) AS p(category_slug, name, slug, description, price, compare_at_price, stock_quantity, sku)
JOIN public.categories c ON c.slug = p.category_slug
ON CONFLICT (slug) DO UPDATE SET
  category_id = EXCLUDED.category_id,
  name = EXCLUDED.name,
  description = EXCLUDED.description,
  price = EXCLUDED.price,
  compare_at_price = EXCLUDED.compare_at_price,
  stock_quantity = EXCLUDED.stock_quantity,
  is_active = EXCLUDED.is_active;
