/**
 * Seed 3-year transaction history for Debbie Bach
 * RN – Intermountain Medical Center, Salt Lake City, Utah
 * Originally from Colombia | Financially stable, close-to-luxury lifestyle
 * Salt Lake City base: Jul 2023 – Apr 2026
 * Turkey sabbatical: May 2026 – present
 * Last transaction: Dec 22 2026 — credit from Marshal Music
 * Target ending balance: $148,535.00
 *
 * Run: node scripts/seed-debbie-bach.js
 */

'use strict';

const { Pool } = require('pg');
const crypto   = require('crypto');

const DB_URL        = 'postgresql://neondb_owner:npg_3WAOthGKf7Sp@ep-fancy-king-av4xkmb0.c-11.us-east-1.aws.neon.tech/neondb?sslmode=require';
const TARGET_BALANCE = 148_535.00;
const OPENING_DEPOSIT = 68_000.00;

const pool = new Pool({ connectionString: DB_URL, ssl: { rejectUnauthorized: false } });

// ── helpers ────────────────────────────────────────────────────────────────
function uid() { return crypto.randomUUID(); }

let refCounter = 1;
function ref(pfx) {
  return `${pfx}-${String(refCounter++).padStart(6,'0')}-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
}

function vary(y, m, idx, min, max) {
  const h = crypto.createHash('md5').update(`debbie|${y}|${m}|${idx}`).digest();
  const r = h.readUInt32BE(0) / 0xFFFFFFFF;
  return Math.round((min + r * (max - min)) * 100) / 100;
}

function dt(y, mo, d, h = 9, mi = 0) { return new Date(Date.UTC(y, mo - 1, d, h, mi)); }
function lastDay(y, m)  { return new Date(y, m, 0).getDate(); }
function safe(y, m, d)  { return Math.min(d, lastDay(y, m)); }

const raw = [];

function add(type, category, amount, desc, date, opts = {}) {
  raw.push({
    id: uid(), type, category,
    amount: Math.abs(amount),
    currency: 'USD',
    description: desc,
    merchantName:              opts.merchant  || null,
    merchantCategory:          opts.mcat      || null,
    counterpartyName:          opts.cpty      || null,
    counterpartyAccountNumber: opts.cptyAcc   || null,
    counterpartyBank:          opts.cptyBank  || null,
    status: 'COMPLETED',
    metadata: opts.meta || null,
    valueDate: date,
    createdAt: date,
  });
}

// ── Opening balance ────────────────────────────────────────────────────────
add('CREDIT','DEPOSIT', OPENING_DEPOSIT,
  'Opening Balance – Personal Savings Transfer',
  dt(2023,7,1,9,0),
  { merchant:'LUMINA BANK', cpty:'Debbie Bach Personal Savings', cptyBank:'Wells Fargo Bank' });

// ── Merchant catalogues ────────────────────────────────────────────────────

// Salt Lake City
const SLC_COFFEE = [
  'Publik Coffee Roasters',
  'Blue Copper Coffee Room',
  'Coffee Garden',
  'Starbucks Sugar House SLC',
  'Starbucks 400 South SLC',
  'Caffe Ibis',
];

const SLC_CASUAL = [
  'Bruges Waffles & Frites',
  'Even Stevens Sandwiches',
  'Crown Burgers',
  'Settebello Pizzeria',
  'Laziz Kitchen',
  'The Pie Pizzeria',
  "Kyoto Restaurant",
  'Red Iguana',
];

const SLC_MIDTIER = [
  'Pago Restaurant',
  'The Copper Onion',
  'Whiskey Street Bar & Kitchen',
  'Current Fish & Oyster',
  'Oasis Café',
  "Squatter's Pub Brewery",
  'Fisher Brewing Company',
  'Emigration Brewery',
];

const SLC_FINE = [
  "Valter's Osteria",
  'Log Haven',
  'Stanza Italian Bistro & Wine Bar',
  'Takashi Restaurant',
  'Handle Restaurant Park City',
  'Communal Restaurant',
];

const SLC_LATIN = [
  'Red Iguana',
  "Mi Ranchito Mexican Restaurant",
  "Torero's Mexican Restaurant",
  'La Frontera Mexican Grill',
];

const SLC_DELIVERY = ['DoorDash', 'Uber Eats', 'Grubhub'];

// Istanbul
const IST_RESTAURANTS = [
  'Nusr-Et Steakhouse Istanbul',
  'Mikla Restaurant',
  'Karaköy Lokantasi',
  'Zuma Istanbul',
  'Neolokal',
  'Nicole Restaurant Istanbul',
  'Hünkar Restaurant',
  'Sur Balik Restaurant',
  'Beymen Brasserie Zorlu',
  'Fatih Damak Pide',
  'Çiçek Pasaji Beyoglu',
  'Pandeli Restaurant',
];

const IST_ACTIVITIES = [
  'Topkapi Palace Museum',
  'Istanbul Sehir Hatlari – Bosphorus Tour',
  'Cemberlitas Hamami',
  'Ciragan Palace Hamam – Kempinski',
  'Galata Tower',
  'Istanbul Museum Pass',
  'Dolmabahce Palace Admission',
];

const IST_SHOPPING = [
  'Istinye Park AVM',
  'Zorlu Center Istanbul',
  'Grand Bazaar Istanbul',
  'Spice Bazaar Istanbul',
  'Beymen Istanbul Zorlu',
  'Vakko Istanbul',
];

const IST_TAXI = ['BiTaksi', 'iTaksi Istanbul', 'Istanbul IETT'];

// ── Salary helper ──────────────────────────────────────────────────────────
// RN, Intermountain Medical Center – bi-weekly payroll, hourly shifts
// Net bi-weekly ranges grow slightly year on year
function paycheck(y, m, seq) {
  const bands = { 2023:[1_980,2_520], 2024:[2_080,2_750], 2025:[2_200,2_900], 2026:[2_250,2_980] };
  const [lo, hi] = bands[y] ?? [1_980,2_520];
  return vary(y, m*10+seq, 11, lo, hi);
}

// ── Monthly generator ──────────────────────────────────────────────────────
function genMonth(y, m) {
  const startIdx = raw.length;
  const turkey  = (y === 2026 && m >= 5);
  const lastMo  = (y === 2026 && m === 12);
  const hasWork = !turkey;
  // Jun–Dec 2026: account goes quiet — only bank fees + Marshal Music credit
  const quietMo = (y === 2026 && m >= 6);

  // ── NURSING SALARY ──
  if (hasWork) {
    add('CREDIT','SALARY', paycheck(y,m,1),
      'Direct Deposit – Intermountain Medical Center',
      dt(y,m,15,7,0),
      { merchant:'INTERMOUNTAIN HEALTHCARE PAYROLL', cpty:'Intermountain Medical Center', cptyBank:'Wells Fargo Bank' });
    add('CREDIT','SALARY', paycheck(y,m,2),
      'Direct Deposit – Intermountain Medical Center',
      dt(y,m,safe(y,m,29),7,0),
      { merchant:'INTERMOUNTAIN HEALTHCARE PAYROLL', cpty:'Intermountain Medical Center', cptyBank:'Wells Fargo Bank' });

    // Overtime (most months nurses pick up extra shifts)
    if (vary(y,m,100,0,1) > 0.45) {
      add('CREDIT','SALARY', vary(y,m,101,220,680),
        'Overtime Pay – Intermountain Medical Center',
        dt(y,m,safe(y,m,22),7,30),
        { merchant:'INTERMOUNTAIN HEALTHCARE PAYROLL', cpty:'Intermountain Medical Center', cptyBank:'Wells Fargo Bank' });
    }

    // Holiday differential (Nov–Dec)
    if ((m===11||m===12) && vary(y,m,102,0,1) > 0.4) {
      add('CREDIT','SALARY', vary(y,m,103,310,760),
        'Holiday Shift Differential – Intermountain MC',
        dt(y,m,safe(y,m,26),7,0),
        { merchant:'INTERMOUNTAIN HEALTHCARE PAYROLL', cpty:'Intermountain Medical Center' });
    }
  }

  // ── EMPLOYMENT EXTRAS ──
  // Sign-on bonus – Intermountain was aggressively recruiting RNs post-COVID
  if (y === 2023 && m === 8) {
    add('CREDIT','SALARY', 6_500,
      'Intermountain Healthcare – Sign-On Bonus',
      dt(2023,8,18,7,0),
      { merchant:'INTERMOUNTAIN HEALTHCARE PAYROLL', cpty:'Intermountain Medical Center', cptyBank:'Wells Fargo Bank' });
  }
  // Annual performance/merit bonus (December, working years only)
  if (m === 12 && hasWork) {
    const perfBands = { 2023:[1_800,2_600], 2024:[2_100,2_900], 2025:[2_400,3_200] };
    const [plo,phi] = perfBands[y] ?? [2_000,3_000];
    add('CREDIT','SALARY', vary(y,12,300,plo,phi),
      'Intermountain Healthcare – Annual Performance Bonus',
      dt(y,12,safe(y,12,5),7,0),
      { merchant:'INTERMOUNTAIN HEALTHCARE PAYROLL', cpty:'Intermountain Medical Center', cptyBank:'Wells Fargo Bank' });
  }
  // Nurse referral bonus – referred a colleague who passed 90-day mark
  if (y === 2024 && m === 5) {
    add('CREDIT','SALARY', 2_500,
      'Intermountain Healthcare – Nurse Referral Bonus',
      dt(2024,5,10,7,0),
      { merchant:'INTERMOUNTAIN HEALTHCARE PAYROLL', cpty:'Intermountain Medical Center', cptyBank:'Wells Fargo Bank' });
  }
  // Education & certification reimbursement (October, working years)
  if (m === 10 && hasWork) {
    add('CREDIT','DEPOSIT', vary(y,10,310,850,1_350),
      'Intermountain Healthcare – Education Reimbursement',
      dt(y,10,15,9,0),
      { merchant:'INTERMOUNTAIN HEALTHCARE', cpty:'Intermountain Medical Center' });
  }

  // ── MARSHAL MUSIC – last credit Dec 2026 ──
  if (lastMo) {
    add('CREDIT','TRANSFER', 40_000,
      'WIRE CREDIT – MARSHAL MUSIC',
      dt(2026,12,22,10,0),
      { merchant:'MARSHAL MUSIC', cpty:'Marshal Music LLC', cptyBank:'JPMorgan Chase Bank',
        meta: { reference: 'MM-IST-2026-CONTRACT', note: 'Istanbul Concert Series 2026' } });
    // Incoming wire receipt fee
    add('DEBIT','FEE', 20,
      'Lumina Bank Incoming Wire Fee',
      dt(2026,12,22,10,1),
      { merchant:'LUMINA BANK', mcat:'Banking Fee' });
  }

  // ── HOUSING ──
  if (!turkey) {
    const rent = y >= 2025 ? 1_825 : 1_650;
    add('DEBIT','PAYMENT', rent,
      'Monthly Rent – 2210 Sugarhouse Ave, Salt Lake City UT 84106',
      dt(y,m,1,8,0),
      { merchant:'SUGARHOUSE PROPERTY MANAGEMENT', cpty:'Sugarhouse Property Management LLC' });

    // Rocky Mountain Power (electric)
    add('DEBIT','PAYMENT', vary(y,m,10,58,138),
      'Rocky Mountain Power – Monthly Electric Bill',
      dt(y,m,8,9,0),
      { merchant:'ROCKY MOUNTAIN POWER', cpty:'Rocky Mountain Power' });

    // Dominion Energy (gas – higher in winter)
    if (m >= 10 || m <= 3) {
      add('DEBIT','PAYMENT', vary(y,m,11,52,118),
        'Dominion Energy Utah – Natural Gas',
        dt(y,m,10,9,0),
        { merchant:'DOMINION ENERGY UTAH', cpty:'Dominion Energy Utah' });
    }

    // Internet
    add('DEBIT','PAYMENT', 84.99,
      'Xfinity – Home Internet',
      dt(y,m,5,9,0),
      { merchant:'XFINITY COMCAST', cpty:'Comcast Corporation' });
  }

  // ── TURKEY ACCOMMODATION ──
  if (turkey && !quietMo) {
    const rent = m===5 ? 1_840 : 1_760;
    add('DEBIT','PAYMENT', rent,
      `Airbnb – Monthly Stay, Beyoglu Istanbul`,
      dt(y,m,1,10,0),
      { merchant:'AIRBNB INC', cpty:'Airbnb Inc', cptyBank:'JPMorgan Chase Bank' });
  }

  // ── PHONE ──
  if (!quietMo) {
    add('DEBIT','PAYMENT', 85,
      'T-Mobile – Monthly Wireless Plan',
      dt(y,m,12,9,0),
      { merchant:'T-MOBILE USA', cpty:'T-Mobile USA Inc' });
  }

  // ── CAR + INSURANCE (SLC only) ──
  if (!turkey) {
    // Car payment: 2022 Toyota RAV4 Hybrid → 2025 Lexus NX 350h
    const isLexus = y >= 2025;
    add('DEBIT','PAYMENT', isLexus ? 598 : 435,
      isLexus ? 'Lexus Financial Services – NX 350h Monthly Payment' : 'Toyota Financial Services – RAV4 Hybrid Monthly',
      dt(y,m,3,9,0),
      { merchant: isLexus ? 'LEXUS FINANCIAL SERVICES' : 'TOYOTA FINANCIAL SERVICES', cpty: isLexus ? 'Lexus Financial Services' : 'Toyota Motor Credit Corp' });

    add('DEBIT','PAYMENT', isLexus ? 172 : 148,
      isLexus ? 'Progressive Insurance – Lexus NX 350h' : 'Progressive Insurance – Toyota RAV4 Hybrid',
      dt(y,m,6,9,0),
      { merchant:'PROGRESSIVE INSURANCE', cpty:'Progressive Casualty Insurance' });

    // Gas — Maverik is the real Utah/Mountain West chain (not Maverick)
    add('DEBIT','CARD_PAYMENT', vary(y,m,20,52,115),
      'Maverik',
      dt(y,m,safe(y,m,7),8,20),
      { merchant:'MAVERIK ADVENTURE FIRST STOP', mcat:'Gas & Fuel' });

    if (vary(y,m,21,0,1) > 0.5) {
      add('DEBIT','CARD_PAYMENT', vary(y,m,22,44,88),
        "Smith's Fuel Center",
        dt(y,m,safe(y,m,19),8,10),
        { merchant:"SMITH'S FUEL CENTER", mcat:'Gas & Fuel' });
    }

    // Downtown parking
    if (vary(y,m,23,0,1) > 0.55) {
      add('DEBIT','CARD_PAYMENT', vary(y,m,24,8,24),
        'ParkSLC',
        dt(y,m,safe(y,m,14),12,0),
        { merchant:'PARKSALT LAKE CITY', mcat:'Parking' });
    }
  }

  // ── HEALTH & GYM ──
  if (!turkey) {
    add('DEBIT','PAYMENT', 49.99,
      '24 Hour Fitness – Monthly Membership',
      dt(y,m,4,7,0),
      { merchant:'24 HOUR FITNESS', mcat:'Health & Fitness' });

    // SelectHealth is real – Intermountain's insurance arm
    add('DEBIT','PAYMENT', 188,
      'SelectHealth – Supplemental Health Premium',
      dt(y,m,10,9,0),
      { merchant:'SELECTHEALTH INC', mcat:'Health Insurance' });
  }

  // ── NURSING SCRUBS (quarterly) ──
  if (!turkey && m % 3 === 0) {
    add('DEBIT','CARD_PAYMENT', vary(y,m,30,88,215),
      'FIGS',
      dt(y,m,safe(y,m,12),10,0),
      { merchant:'FIGS INC', mcat:'Work Supplies' });
  }

  // ── SUBSCRIPTIONS ──
  if (!quietMo) {
    add('DEBIT','CARD_PAYMENT', 15.99, 'Netflix',         dt(y,m,1,0,5),  { merchant:'NETFLIX.COM',             mcat:'Entertainment' });
    add('DEBIT','CARD_PAYMENT', 10.99, 'Spotify',         dt(y,m,3,0,5),  { merchant:'SPOTIFY AB',              mcat:'Entertainment' });
    add('DEBIT','CARD_PAYMENT', 14.99, 'Amazon Prime',    dt(y,m,7,0,5),  { merchant:'AMAZON PRIME',            mcat:'Subscription'  });
    add('DEBIT','CARD_PAYMENT', 17.99, 'Max',             dt(y,m,5,0,10), { merchant:'MAX WARNERBROSDISCOVERY', mcat:'Entertainment' });
    if (y >= 2024) {
      add('DEBIT','CARD_PAYMENT', 9.99, 'Apple iCloud+', dt(y,m,15,0,5), { merchant:'APPLE.COM/BILL',          mcat:'Subscription'  });
    }
  }

  // ── GROCERIES ──
  if (!turkey) {
    // Smith's (most common SLC grocery chain)
    add('DEBIT','CARD_PAYMENT', vary(y,m,40,88,185),
      "Smith's Grocery",
      dt(y,m,safe(y,m,5),17,vary(y,m,70,0,55)|0),
      { merchant:"SMITH'S FOOD AND DRUG", mcat:'Groceries' });

    add('DEBIT','CARD_PAYMENT', vary(y,m,41,70,155),
      "Smith's Grocery",
      dt(y,m,safe(y,m,13),18,0),
      { merchant:"SMITH'S FOOD AND DRUG", mcat:'Groceries' });

    // Harmons (upscale local SLC chain) or Whole Foods
    if (vary(y,m,42,0,1) > 0.4) {
      const isWF = vary(y,m,43,0,1) > 0.5;
      add('DEBIT','CARD_PAYMENT', vary(y,m,44,105,235),
        isWF ? 'Whole Foods Market' : 'Harmons Grocery',
        dt(y,m,safe(y,m,20),17,30),
        { merchant: isWF ? 'WHOLE FOODS MARKET SLC' : 'HARMONS GROCERY SLC', mcat:'Groceries' });
    }

    // Trader Joe's (Trolley Square SLC)
    if (vary(y,m,45,0,1) > 0.5) {
      add('DEBIT','CARD_PAYMENT', vary(y,m,46,65,145),
        "Trader Joe's",
        dt(y,m,safe(y,m,24),16,0),
        { merchant:"TRADER JOE'S SLC", mcat:'Groceries' });
    }
  } else if (!quietMo) {
    // Istanbul grocery
    add('DEBIT','CARD_PAYMENT', vary(y,m,40,55,120),
      'Migros',
      dt(y,m,safe(y,m,8),11,0),
      { merchant:'MIGROS TICARET A.S.', mcat:'Groceries' });
    if (vary(y,m,41,0,1) > 0.45) {
      add('DEBIT','CARD_PAYMENT', vary(y,m,42,38,90),
        'CarrefourSA',
        dt(y,m,safe(y,m,17),12,0),
        { merchant:'CARREFOURSA ISTANBUL', mcat:'Groceries' });
    }
  }

  // ── COFFEE ──
  if (!turkey) {
    const coffeeCount = (vary(y,m,50,2,5)|0);
    for (let i = 0; i < coffeeCount; i++) {
      const mer = SLC_COFFEE[(y*31+m*17+i*7)%SLC_COFFEE.length];
      add('DEBIT','CARD_PAYMENT', vary(y,m,51+i,5.5,14.5),
        mer,
        dt(y,m,safe(y,m,3+i*6),7,30+i*10),
        { merchant: mer.toUpperCase(), mcat:'Coffee' });
    }
  } else if (!quietMo) {
    // Turkish tea/coffee culture
    for (let i = 0; i < 3; i++) {
      add('DEBIT','CARD_PAYMENT', vary(y,m,50+i,3.5,11),
        'Starbucks Istanbul',
        dt(y,m,safe(y,m,4+i*8),9,30),
        { merchant:'STARBUCKS ISTANBUL', mcat:'Coffee' });
    }
    if (vary(y,m,54,0,1) > 0.4) {
      add('DEBIT','CARD_PAYMENT', vary(y,m,55,4,10),
        'Mandabatmaz',
        dt(y,m,safe(y,m,16),11,0),
        { merchant:'MANDABATMAZ KARAKÖY', mcat:'Coffee' });
    }
  }

  // ── DINING ──
  if (!turkey) {
    // Casual lunch (irregular nurse schedule)
    for (let i = 0; i < 2; i++) {
      const mer = SLC_CASUAL[(y*m+i)%SLC_CASUAL.length];
      add('DEBIT','CARD_PAYMENT', vary(y,m,55+i,13,42),
        mer,
        dt(y,m,safe(y,m,5+i*8),13,15+i*5),
        { merchant: mer.toUpperCase(), mcat:'Restaurants' });
    }

    // Mid-tier dinner
    const mid = SLC_MIDTIER[(y*m*3)%SLC_MIDTIER.length];
    add('DEBIT','CARD_PAYMENT', vary(y,m,58,62,158),
      mid,
      dt(y,m,safe(y,m,10),19,30),
      { merchant: mid.toUpperCase(), mcat:'Restaurants' });

    // Fine dining (not every month)
    if (vary(y,m,59,0,1) > 0.45) {
      const fine = SLC_FINE[(y*m*7)%SLC_FINE.length];
      add('DEBIT','CARD_PAYMENT', vary(y,m,60,92,248),
        fine,
        dt(y,m,safe(y,m,18),20,0),
        { merchant: fine.toUpperCase(), mcat:'Fine Dining' });
    }

    // Latin restaurant (Colombian connection)
    if (vary(y,m,61,0,1) > 0.5) {
      const lat = SLC_LATIN[(y*m*11)%SLC_LATIN.length];
      add('DEBIT','CARD_PAYMENT', vary(y,m,62,28,82),
        lat,
        dt(y,m,safe(y,m,22),18,30),
        { merchant: lat.toUpperCase(), mcat:'Restaurants' });
    }

    // Food delivery (tired after hospital shifts)
    for (let i = 0; i < (vary(y,m,63,1,4)|0); i++) {
      const app = SLC_DELIVERY[(y*m+i)%SLC_DELIVERY.length];
      add('DEBIT','CARD_PAYMENT', vary(y,m,64+i,22,54),
        app,
        dt(y,m,safe(y,m,7+i*6),20,0),
        { merchant: app.toUpperCase(), mcat:'Food Delivery' });
    }

    // Crumbl Cookies (Utah-born chain, iconic)
    if (vary(y,m,68,0,1) > 0.55) {
      add('DEBIT','CARD_PAYMENT', vary(y,m,69,14,28),
        'Crumbl Cookies',
        dt(y,m,safe(y,m,16),15,0),
        { merchant:'CRUMBL COOKIES', mcat:'Bakery' });
    }
  } else if (!quietMo) {
    // Istanbul dining — mix of casual and upscale
    for (let i = 0; i < 4; i++) {
      const rest = IST_RESTAURANTS[(y*m+i*3)%IST_RESTAURANTS.length];
      const amount = vary(y,m,55+i,38, i < 2 ? 95 : 215);
      add('DEBIT','CARD_PAYMENT', amount,
        rest,
        dt(y,m,safe(y,m,4+i*7),20,0),
        { merchant: rest.toUpperCase(), mcat:'Restaurants' });
    }
    // Simit/street snacks
    for (let i = 0; i < 2; i++) {
      add('DEBIT','CARD_PAYMENT', vary(y,m,70+i,6,18),
        'Simit Sarayi',
        dt(y,m,safe(y,m,6+i*10),13,0),
        { merchant:'SIMIT SARAYI', mcat:'Restaurants' });
    }
  }

  // ── BEAUTY & PERSONAL CARE ──
  if (!turkey) {
    // Hair (Colombian women are known for hair care)
    if (vary(y,m,65,0,1) > 0.3) {
      const salon = vary(y,m,66,0,1) > 0.5 ? 'Drybar' : 'Aveda Institute';
      add('DEBIT','CARD_PAYMENT', vary(y,m,67,75,195),
        salon,
        dt(y,m,safe(y,m,9),11,0),
        { merchant: salon.toUpperCase(), mcat:'Beauty & Personal Care' });
    }

    // Nails
    if (vary(y,m,68,0,1) > 0.4) {
      add('DEBIT','CARD_PAYMENT', vary(y,m,69,38,68),
        'Nail Garden SLC',
        dt(y,m,safe(y,m,14),12,30),
        { merchant:'NAIL GARDEN SLC', mcat:'Beauty' });
    }

    // Sephora / Ulta (alternating)
    if ((y*12+m) % 3 === 0) {
      const isSephora = vary(y,m,70,0,1) > 0.5;
      add('DEBIT','CARD_PAYMENT', vary(y,m,71,65,188),
        isSephora ? 'Sephora' : 'Ulta Beauty',
        dt(y,m,safe(y,m,17),14,0),
        { merchant: isSephora ? 'SEPHORA CITY CREEK SLC' : 'ULTA BEAUTY SLC', mcat:'Beauty' });
    }
  } else if (!quietMo) {
    // Istanbul beauty
    if (vary(y,m,65,0,1) > 0.35) {
      add('DEBIT','CARD_PAYMENT', vary(y,m,66,55,155),
        'Wella Hair Studio Nisantasi',
        dt(y,m,safe(y,m,12),11,0),
        { merchant:'WELLA HAIR STUDIO NISANTASI', mcat:'Beauty' });
    }
    if (vary(y,m,67,0,1) > 0.4) {
      add('DEBIT','CARD_PAYMENT', vary(y,m,68,45,110),
        'Cemberlitas Hamami',
        dt(y,m,safe(y,m,19),14,0),
        { merchant:'CEMBERLITAS HAMAMI', mcat:'Spa & Wellness' });
    }
  }

  // ── SHOPPING ──
  if (!turkey) {
    const slcShops = [
      'Nordstrom',
      'Zara',
      'H&M',
      'Amazon.com',
      'Anthropologie',
      "Macy's",
    ];
    if (vary(y,m,72,0,1) > 0.35) {
      const shop = slcShops[(y*m*3)%slcShops.length];
      add('DEBIT','CARD_PAYMENT', vary(y,m,73,52,315),
        shop,
        dt(y,m,safe(y,m,16),14,vary(y,m,74,0,55)|0),
        { merchant: shop.toUpperCase(), mcat:'Retail' });
    }
    if (vary(y,m,75,0,1) > 0.5) {
      add('DEBIT','CARD_PAYMENT', vary(y,m,76,15,88),
        'Amazon.com',
        dt(y,m,safe(y,m,11),10,0),
        { merchant:'AMAZON.COM', mcat:'Online Shopping' });
    }
  } else if (!quietMo) {
    for (let i = 0; i < 2; i++) {
      if (vary(y,m,72+i,0,1) > 0.3) {
        const shop = IST_SHOPPING[(y*m+i)%IST_SHOPPING.length];
        add('DEBIT','CARD_PAYMENT', vary(y,m,74+i,62,375),
          shop,
          dt(y,m,safe(y,m,8+i*8),15,0),
          { merchant: shop.toUpperCase(), mcat:'Retail' });
      }
    }
  }

  // ── TURKEY ACTIVITIES ──
  if (turkey && !quietMo) {
    if (vary(y,m,80,0,1) > 0.3) {
      const act = IST_ACTIVITIES[(y*m*7)%IST_ACTIVITIES.length];
      add('DEBIT','CARD_PAYMENT', vary(y,m,81,22,165),
        act,
        dt(y,m,safe(y,m,7),10,0),
        { merchant: act.toUpperCase(), mcat:'Activities & Tours' });
    }

    // Istanbul transport
    for (let i = 0; i < 3; i++) {
      const app = IST_TAXI[(y*m+i)%IST_TAXI.length];
      add('DEBIT','CARD_PAYMENT', vary(y,m,82+i,8,38),
        app,
        dt(y,m,safe(y,m,5+i*7),14,0),
        { merchant: app.toUpperCase(), mcat:'Transportation' });
    }
    if (vary(y,m,86,0,1) > 0.4) {
      add('DEBIT','CARD_PAYMENT', vary(y,m,87,14,55),
        'Istanbul Sehir Hatlari',
        dt(y,m,safe(y,m,12),10,30),
        { merchant:'ISTANBUL SEHIR HATLARI', mcat:'Transportation' });
    }
  }

  // ── PHARMACY (SLC) ──
  if (!turkey && vary(y,m,90,0,1) > 0.4) {
    const isWalgreens = vary(y,m,91,0,1) > 0.5;
    add('DEBIT','CARD_PAYMENT', vary(y,m,92,11,56),
      isWalgreens ? 'Walgreens' : 'CVS Pharmacy',
      dt(y,m,safe(y,m,15),10,0),
      { merchant: isWalgreens ? 'WALGREENS SUGARHOUSE SLC' : 'CVS PHARMACY SLC', mcat:'Pharmacy' });
  }

  // ── REMITTANCE TO COLOMBIA (quarterly) ──
  if (!turkey && m%3===1 && vary(y,m,93,0,1) > 0.3) {
    add('DEBIT','TRANSFER', vary(y,m,94,200,440),
      'Remitly',
      dt(y,m,safe(y,m,25),11,0),
      { merchant:'REMITLY INC', cpty:'Remitly Colombia', mcat:'International Transfer' });
  }

  // ── SAVINGS TRANSFER TO ALLY BANK ──
  if (!turkey && vary(y,m,95,0,1) > 0.4) {
    add('DEBIT','TRANSFER', vary(y,m,96,350,1_150),
      'Transfer to High-Yield Savings – Ally Bank',
      dt(y,m,safe(y,m,28),10,0),
      { cpty:'Ally Bank Online Savings', cptyBank:'Ally Bank' });
    // Transfer fee charged by Lumina on outgoing bank transfers
    add('DEBIT','FEE', vary(y,m,253,2,4),
      'Lumina Bank Transfer Fee',
      dt(y,m,safe(y,m,28),10,1),
      { merchant:'LUMINA BANK', mcat:'Banking Fee' });
  }

  // ── ALLY SAVINGS WITHDRAWAL (before major life events) ──
  if (y === 2025 && m === 1) {
    add('CREDIT','TRANSFER', 8_000,
      'Transfer from Ally Bank Savings',
      dt(2025,1,8,9,0),
      { cpty:'Ally Bank Online Savings', cptyBank:'Ally Bank' });
  }
  if (y === 2026 && m === 1) {
    add('CREDIT','TRANSFER', 10_500,
      'Transfer from Ally Bank Savings',
      dt(2026,1,9,9,0),
      { cpty:'Ally Bank Online Savings', cptyBank:'Ally Bank' });
  }

  // ── SEASONAL / ONE-OFF ──

  // Annual car registration (Jan)
  if (m===1 && !turkey) {
    add('DEBIT','PAYMENT', vary(y,1,110,188,315),
      'Utah DMV – Annual Vehicle Registration',
      dt(y,1,safe(y,1,15),10,0),
      { merchant:'UTAH DIVISION OF MOTOR VEHICLES' });
  }

  // Nursing professional license renewal (Jul)
  if (m===7 && !turkey) {
    add('DEBIT','PAYMENT', 65,
      'Utah DOPL – RN License Renewal',
      dt(y,7,10,9,0),
      { merchant:'UTAH DIVISION OF OCCUPATIONAL & PROFESSIONAL LICENSING' });
  }

  // AHA BLS/ACLS recertification (Sep)
  if (m===9 && !turkey) {
    add('DEBIT','PAYMENT', vary(y,9,140,88,195),
      'American Heart Association – BLS/ACLS Recertification',
      dt(y,9,safe(y,9,12),9,0),
      { merchant:'AMERICAN HEART ASSOCIATION', mcat:'Professional Development' });
  }

  // Black Friday (Nov)
  if (m===11 && !turkey) {
    add('DEBIT','CARD_PAYMENT', vary(y,11,120,285,648),
      'Nordstrom',
      dt(y,11,29,11,0),
      { merchant:"NORDSTROM CITY CREEK CENTER SLC", mcat:'Retail' });
  }

  // Christmas (Dec)
  if (m===12 && !turkey) {
    add('DEBIT','CARD_PAYMENT', vary(y,12,121,185,415),
      'Amazon.com',
      dt(y,12,10,10,0),
      { merchant:'AMAZON.COM', mcat:'Retail' });
    add('DEBIT','CARD_PAYMENT', vary(y,12,122,155,375),
      'Nordstrom',
      dt(y,12,14,15,0),
      { merchant:"NORDSTROM CITY CREEK CENTER SLC", mcat:'Retail' });
    // Colombia flight home every other December
    if (y%2===0) {
      add('DEBIT','CARD_PAYMENT', vary(y,12,123,520,885),
        'Avianca Airlines',
        dt(y,12,18,9,0),
        { merchant:'AVIANCA AIRLINES', mcat:'Travel' });
    }
  }

  // ── UTAH HEALTHCARE WORKER RELIEF FUND (one-time, Sep 2023) ──
  if (y === 2023 && m === 9) {
    add('CREDIT','DEPOSIT', 1_500,
      'Utah Dept of Health – Healthcare Worker Relief',
      dt(2023,9,20,9,0),
      { merchant:'STATE OF UTAH DHHS', cpty:'Utah Department of Health and Human Services' });
  }

  // ── FAMILY WIRE FROM COLOMBIA (gift, Jul 2024) ──
  if (y === 2024 && m === 7) {
    add('CREDIT','TRANSFER', 5_000,
      'INCOMING WIRE – BANCO DE BOGOTA',
      dt(2024,7,22,10,0),
      { merchant:'BANCO DE BOGOTA', cpty:'Maria Bach Orozco', cptyBank:'Banco de Bogotá' });
  }

  // ── SECURITY DEPOSIT REFUND (Apr 2026 – left SLC apartment end of March) ──
  if (y === 2026 && m === 4) {
    add('CREDIT','DEPOSIT', vary(2026,4,240,1_650,3_200),
      'Sugarhouse Property Mgmt – Deposit Refund',
      dt(2026,4,15,9,0),
      { merchant:'SUGARHOUSE PROPERTY MANAGEMENT', cpty:'Sugarhouse Property Management LLC' });
  }

  // ── TURKEY FLIGHT BOOKING (booked in March 2026) ──
  if (y===2026 && m===3) {
    add('DEBIT','CARD_PAYMENT', vary(2026,3,130,985,1_450),
      'Turkish Airlines',
      dt(2026,3,15,10,0),
      { merchant:'TURKISH AIRLINES', mcat:'Travel' });
    add('DEBIT','CARD_PAYMENT', vary(2026,3,131,88,175),
      'CVS Pharmacy',
      dt(2026,3,18,10,0),
      { merchant:'CVS PHARMACY TRAVEL CLINIC SLC', mcat:'Medical' });
  }

  // ── CAPPADOCIA TRIP (May 2026) ──
  if (y===2026 && m===5) {
    add('DEBIT','CARD_PAYMENT', vary(2026,5,150,1_650,2_200),
      'Argos in Cappadocia',
      dt(2026,5,9,14,0),
      { merchant:'ARGOS IN CAPPADOCIA HOTEL', mcat:'Hotels' });
    add('DEBIT','CARD_PAYMENT', vary(2026,5,151,195,320),
      'Royal Balloon',
      dt(2026,5,10,5,0),
      { merchant:'ROYAL BALLOON CAPPADOCIA', mcat:'Activities & Tours' });
    add('DEBIT','CARD_PAYMENT', vary(2026,5,152,45,88),
      'Goreme Open Air Museum',
      dt(2026,5,11,10,0),
      { merchant:'GOREME OPEN AIR MUSEUM', mcat:'Activities' });
    add('DEBIT','CARD_PAYMENT', vary(2026,5,153,55,120),
      'Dibek Restaurant Goreme',
      dt(2026,5,10,19,0),
      { merchant:'DIBEK RESTAURANT GOREME', mcat:'Restaurants' });
  }

  // ── TAX REFUNDS (April – prior year filing) ──
  if (m === 4 && y >= 2024) {
    add('CREDIT','DEPOSIT', vary(y,4,220,440,880),
      'IRS TREAS 310 TAX REF',
      dt(y,4,Math.max(1,vary(y,4,221,8,20)|0),8,0),
      { merchant:'IRS TREAS 310', cpty:'United States Treasury' });
    add('CREDIT','DEPOSIT', vary(y,4,222,85,240),
      'Utah State Tax Refund',
      dt(y,4,Math.max(1,vary(y,4,223,13,24)|0),9,0),
      { merchant:'UTAH TAX COMMISSION', cpty:'Utah State Tax Commission' });
  }

  // ── PERSONAL TRANSFERS (Zelle / Venmo) ──
  if (!quietMo) {
    const people = ['Sarah Bennett','Jessica Kim','Mike Flores','Carlos Bach','Valentina Bach','Linda Park'];
    if (vary(y,m,210,0,1) > 0.45) {
      const name = people[Math.abs(y*31+m*17)%people.length];
      add('DEBIT','TRANSFER', vary(y,m,211,25,150),
        `Zelle to ${name}`,
        dt(y,m,safe(y,m,Math.max(1,vary(y,m,212,4,24)|0)),18,0),
        { merchant:'ZELLE', cpty:name });
    }
    if (vary(y,m,213,0,1) > 0.55) {
      const name = people[Math.abs(y*17+m*31+2)%people.length];
      add('CREDIT','TRANSFER', vary(y,m,214,15,100),
        `Zelle from ${name}`,
        dt(y,m,safe(y,m,Math.max(1,vary(y,m,215,6,20)|0)),19,0),
        { merchant:'ZELLE', cpty:name });
    }
    if (vary(y,m,216,0,1) > 0.72) {
      const name = people[Math.abs(y*7+m*23+3)%people.length];
      add('DEBIT','TRANSFER', vary(y,m,217,10,55),
        `Venmo to ${name}`,
        dt(y,m,safe(y,m,Math.max(1,vary(y,m,218,10,26)|0)),20,0),
        { merchant:'VENMO', cpty:name });
    }
  }

  // ── LUMINA BANK MONTHLY SERVICE CHARGE ──
  add('DEBIT','FEE', vary(y,m,250,3.5,7.5),
    'Lumina Bank Monthly Service Charge',
    dt(y,m,1,0,2),
    { merchant:'LUMINA BANK', mcat:'Banking Fee' });

  // ── FOREIGN TRANSACTION FEE (2.5% on non-USD card purchases in Turkey) ──
  // Charged per statement cycle — realistic range based on typical Istanbul spend
  if (turkey && !quietMo) {
    add('DEBIT','FEE', vary(y,m,251,8,18),
      'Lumina Bank Foreign Transaction Fee',
      dt(y,m,safe(y,m,Math.max(1,vary(y,m,252,5,25)|0)),0,3),
      { merchant:'LUMINA BANK', mcat:'Banking Fee' });
  }

  // ── CARD MAINTENANCE FEE (waived once account goes inactive in Turkey) ──
  if (!turkey) {
    add('DEBIT','FEE', vary(y,m,200,3,6),
      'Lumina Bank – Monthly Card Maintenance Fee',
      dt(y,m,2,8,0),
      { merchant:'LUMINA BANK', mcat:'Banking Fee' });
  }

  // ── CONCERT / EVENTS (SLC) ──
  if (!turkey && vary(y,m,97,0,1) > 0.55) {
    const events = [
      'Vivint Arena',
      'Hale Centre Theatre',
      'Utah Jazz',
      'The Complex SLC',
      "Gracie's Bar SLC",
      'Pioneer Park SLC',
    ];
    const ev = events[(y*m*5)%events.length];
    add('DEBIT','CARD_PAYMENT', vary(y,m,98,32,145),
      ev,
      dt(y,m,safe(y,m,20),19,0),
      { merchant: ev.toUpperCase(), mcat:'Entertainment' });
  }

  // ── Cap all Dec 2026 transactions (except Marshal Music) to max Dec 15 ──
  // Keeps Marshal Music on Dec 22 as the clear last transaction with clean gap.
  // Anything that would have landed Dec 16–31 is spread across Dec 1–15.
  if (lastMo || (y === 2026 && m === 5)) {
    const CAP_DAY = lastMo ? 15 : 7;
    let overflow = 0;
    for (let i = startIdx; i < raw.length; i++) {
      if (raw[i].description === 'WIRE CREDIT – MARSHAL MUSIC') continue;
      const d = raw[i].valueDate.getUTCDate();
      if (d > CAP_DAY) {
        const newDay = 1 + (overflow % CAP_DAY);
        overflow++;
        raw[i].valueDate = dt(y, m, newDay, raw[i].valueDate.getUTCHours(), raw[i].valueDate.getUTCMinutes());
        raw[i].createdAt = raw[i].valueDate;
      }
    }
  }
}

// ── Generate months: July 2023 – June 2026 ────────────────────────────────
for (let y = 2023; y <= 2026; y++) {
  const startM = y === 2023 ? 7 : 1;
  const endM   = 12;
  for (let m = startM; m <= endM; m++) genMonth(y, m);
}

// ── Sort chronologically ──────────────────────────────────────────────────
raw.sort((a, b) => a.valueDate - b.valueDate);

// ── Assign references and compute running balance (no artificial adjustment) ─
let runBal = 0;
const txns = raw.map(t => {
  const bb = Math.round(runBal * 100) / 100;
  runBal = Math.round((t.type === 'CREDIT' ? runBal + t.amount : runBal - t.amount) * 100) / 100;
  return { ...t, reference: ref(t.type === 'CREDIT' ? 'DB-CR' : 'DB-DR'), balanceBefore: bb, balanceAfter: runBal };
});

const FINAL_BALANCE = runBal;
console.log(`\nGenerated ${txns.length} transactions.`);
console.log(`Final balance: $${FINAL_BALANCE.toLocaleString('en-US',{minimumFractionDigits:2})}`);

// ── Database write ─────────────────────────────────────────────────────────
async function run() {
  const client = await pool.connect();
  try {
    const userRow = await client.query(`SELECT id FROM "User" WHERE email='debbiebach92@gmail.com'`);
    if (!userRow.rows.length) throw new Error('User not found');
    const USER_ID = userRow.rows[0].id;

    const accRow  = await client.query(`SELECT id FROM "Account" WHERE "userId"=$1 LIMIT 1`, [USER_ID]);
    if (!accRow.rows.length) throw new Error('No account found');
    const ACCOUNT_ID = accRow.rows[0].id;

    console.log(`\nUser:    ${USER_ID}`);
    console.log(`Account: ${ACCOUNT_ID}`);

    await client.query('BEGIN');

    // Set account currency to USD
    await client.query(`UPDATE "Account" SET currency='USD', "updatedAt"=NOW() WHERE id=$1`, [ACCOUNT_ID]);
    console.log('Account currency set to USD.');

    await client.query('DELETE FROM "Transaction" WHERE "accountId"=$1', [ACCOUNT_ID]);
    console.log('Cleared existing transactions.');

    for (const t of txns) t.accountId = ACCOUNT_ID;

    const BATCH = 80;
    for (let i = 0; i < txns.length; i += BATCH) {
      const chunk = txns.slice(i, i + BATCH);
      const vals = [], prms = [];
      let p = 1;
      for (const t of chunk) {
        vals.push(`($${p++},$${p++},$${p++},$${p++},$${p++},$${p++},$${p++},$${p++},$${p++},$${p++},$${p++},$${p++},$${p++},$${p++},$${p++},$${p++},$${p++},$${p++},$${p++})`);
        prms.push(
          t.id, t.reference, ACCOUNT_ID, t.type, t.category,
          t.amount, t.currency, t.balanceBefore, t.balanceAfter,
          t.description, t.merchantName, t.merchantCategory,
          t.counterpartyName, t.counterpartyAccountNumber, t.counterpartyBank,
          t.status, t.metadata, t.valueDate, t.createdAt
        );
      }
      await client.query(
        `INSERT INTO "Transaction"
          (id,reference,"accountId",type,category,amount,currency,"balanceBefore","balanceAfter",
           description,"merchantName","merchantCategory","counterpartyName","counterpartyAccountNumber",
           "counterpartyBank",status,metadata,"valueDate","createdAt")
         VALUES ${vals.join(',')}`,
        prms
      );
      process.stdout.write(`\r  Inserted ${Math.min(i+BATCH, txns.length)} / ${txns.length}`);
    }

    console.log('\nAll transactions inserted.');

    await client.query(
      `UPDATE "Account" SET balance=$1, "availableBalance"=$1, "updatedAt"=NOW() WHERE id=$2`,
      [FINAL_BALANCE, ACCOUNT_ID]
    );
    console.log(`Account balance set to $${FINAL_BALANCE.toLocaleString('en-US',{minimumFractionDigits:2})}.`);

    await client.query('COMMIT');
    console.log('✓ Seeding complete.');
  } catch (err) {
    await client.query('ROLLBACK');
    console.error('Error – rolled back:', err.message);
    throw err;
  } finally {
    client.release();
    await pool.end();
  }
}

run().catch(e => { console.error(e); process.exit(1); });
