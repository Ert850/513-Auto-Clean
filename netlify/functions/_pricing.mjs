// lib/catalog/seed.ts
var VEHICLE_SIZES = [
  { id: "small", label: "Small", examples: "Sedan, coupe, hatchback", upchargeCents: 0, extraMin: 0 },
  { id: "medium", label: "Medium", examples: "SUV, truck, crossover", upchargeCents: 1e3, extraMin: 15 },
  { id: "large", label: "Large", examples: "3 row SUV, 7+ passenger van", upchargeCents: 2500, extraMin: 30 }
];
var c = (id, name, category, durationMin, removable = true) => ({
  id,
  name,
  category,
  durationMin,
  valueCents: null,
  materialsCostCents: null,
  removable
});
var COMPONENTS = [
  /* ---- interior: basic ---- */
  c("int-blowout", "Blowout and vacuum of seats, carpet and trunk", "interior", 45, false),
  c("int-mats-clean", "Clean floor mats", "interior", 15),
  c("int-surfaces", "Clean surfaces", "interior", 20),
  c("int-grime", "Remove major interior grime", "interior", 30),
  /* ---- interior: full ---- */
  c("int-vac-deep", "Thorough vacuum of seats, carpet and trunk", "interior", 45, false),
  c("int-engrained", "Remove engrained particles", "interior", 40),
  c("int-shampoo", "Scrub upholstery", "interior", 60),
  // No time of its own: it happens during the scrub (Elijah's list, December 22).
  c("int-minor-stains", "Treat and reduce minor stains", "interior", 0),
  c("int-mats-dress", "Wash and dress floor mats", "interior", 20),
  c("int-leather", "Condition leather", "interior", 30),
  c("int-glass", "Clean glass", "interior", 15),
  c("int-jams", "Clean door jambs", "interior", 15),
  // Part of the surface and crevice time (Elijah, December 22).
  c("int-console", "Clean glove box and center console", "interior", 0),
  c("int-crevice", "Brush detail crevices", "interior", 45),
  /* ---- interior: showroom ---- */
  c("int-steam-full", "Full upholstery and applicable trim steam treatment", "interior", 60),
  // Part of the steam hour. Set-in stains are the Deep stain treatment extra.
  c("int-light-extract", "Light stain extraction", "interior", 0),
  c("int-fiber-removal", "Individual removal of engrained fibers in upholstery", "interior", 90),
  c("int-mat-protect", "Floor mat water resistant protection", "interior", 20),
  c("int-trim-ceramic", "Full trim ceramic sealant coating and protection", "interior", 45),
  c("int-metal-ceramic", "Ceramic sealant protection of all interior metal and paint", "interior", 45),
  /* ---- exterior ---- */
  c("ext-rinse-hubcaps", "Rinse exterior and scrub hubcaps", "exterior", 15, false),
  c("ext-prewash", "Pre-wash", "exterior", 15, false),
  c("ext-bug", "Bug removal", "exterior", 20),
  c("ext-handwash-gentle", "Gentle hand wash", "exterior", 25, false),
  c("ext-handwash", "Hand wash", "exterior", 30, false),
  c("ext-windows", "Clean windows and mirrors", "exterior", 10),
  c("ext-towel-dry", "Towel dry all surfaces", "exterior", 15),
  c("ext-blow-towel", "Blow dry and towel dry", "exterior", 20),
  c("ext-wheels", "Wheels: hubcaps, tires and wheel wells scrubbed", "exterior", 30),
  c("ext-tire-dress", "Tire dressing", "exterior", 10),
  c("ext-paint-decon", "Paint decontamination", "exterior", 45),
  c("ext-clay-towel", "Clay towel", "exterior", 30),
  c("ext-water-spot", "Hard water spot treatment", "exterior", 30),
  c("ext-engine-bay", "Engine bay clean and protect", "exterior", 30),
  c("ext-ceramic", "Ceramic wax sealant applied", "exterior", 45)
];
var BASIC_INT_IDS = ["int-blowout", "int-mats-clean", "int-surfaces", "int-grime"];
var FULL_INT_IDS = [
  "int-vac-deep",
  "int-engrained",
  "int-shampoo",
  "int-minor-stains",
  "int-mats-dress",
  "int-leather",
  "int-glass",
  "int-jams",
  "int-console",
  "int-crevice"
];
var BASIC_EXT_IDS = [
  "ext-prewash",
  "ext-bug",
  "ext-handwash",
  "ext-blow-towel",
  "ext-wheels",
  "ext-tire-dress"
];
var MAINT_PRIOR = { minMonths: 1, maxMonths: 3 };
var BASIC_INT_CENTS = 14500;
var MAINT_INT_CENTS = 13e3;
var PACKAGES = [
  /* ---------------- interior ---------------- */
  {
    id: "maintenance-interior",
    slug: "maintenance-interior",
    name: "Maintenance",
    category: "interior",
    tagline: "Keeps an already detailed car right.",
    note: `The same work as a Basic Interior, for a car detailed in the last ${MAINT_PRIOR.maxMonths} months. Regulars save $${(BASIC_INT_CENTS - MAINT_INT_CENTS) / 100} compared with a Basic Interior. It resets the everyday mess: crumbs, dust, fingerprints, mats. It does NOT include shampooing or stain work. If it has been longer than ${MAINT_PRIOR.maxMonths} months, or something has been spilled since, start from Basic or Full instead.`,
    notIncluded: ["Shampoo or stain work", "Deep cleaning: it keeps an already detailed car that way"],
    tip: `Been longer than ${MAINT_PRIOR.maxMonths} months, or a spill since? Start from Basic or Full instead.`,
    priceCents: MAINT_INT_CENTS,
    durationMin: 105,
    componentIds: [...BASIC_INT_IDS],
    featured: false,
    sortOrder: 0,
    /** Returning customers only, 1 to 3 months after a previous detail. */
    requiresPriorDetail: MAINT_PRIOR
  },
  {
    id: "basic-interior",
    slug: "basic-interior",
    name: "Basic Interior",
    category: "interior",
    tagline: "A solid clean that gets the everyday grime out.",
    note: "A blowout and thorough vacuum through the seats, carpet and trunk, mats cleaned, surfaces wiped down, and the visible grime taken off. The car looks and feels clean when you get back in it. It does NOT shampoo or extract the upholstery, treat set-in stains, condition leather, or brush out every seam and crevice. A vacuum and air compressor blow out alone does not lift what has worked its way down into the upholstery, so engrained fibers, pet hair and grit in the carpet will not all come out, and stains already in the fabric will still be there. Most will come out with a Full Interior, or with Basic plus pet hair removal, a stain treatment, or both.",
    notIncluded: ["Shampooing or extracting the upholstery", "Treating set-in stains", "Leather conditioning", "Every seam and crevice brushed out"],
    tip: "Pet hair or stains? Add pet hair removal or a stain treatment, or pick Full Interior.",
    priceCents: BASIC_INT_CENTS,
    durationMin: 120,
    componentIds: [...BASIC_INT_IDS],
    featured: false,
    sortOrder: 1
  },
  {
    id: "full-interior",
    slug: "full-interior",
    name: "Full Interior",
    category: "interior",
    tagline: "A deep, top to bottom detail that makes it feel new again.",
    note: "Everything in Basic, then the deep work: engrained particles pulled out of the carpet, upholstery scrubbed, minor stains treated and reduced, mats washed and dressed, leather conditioned, glass and door jambs cleaned, glove box and center console cleaned, and every crevice brush detailed. It does NOT guarantee a stain comes out completely, steam clean the whole vehicle, or remove the seats to get underneath them. Most engrained fibers and pet hair come out at this level, but the truly stubborn ones woven deep into the carpet backing need the individual fiber lifting in Showroom Ready Restoration. Deep set stains want the Stain Treatment extra and lingering smells want the Ozone Odor Reset.",
    notIncluded: ["Every set-in stain gone completely: some only fade", "Steam cleaning the whole vehicle", "Taking the seats out to clean underneath"],
    tip: "Deep stains or smells? Add a Stain Treatment or the Ozone Odor Reset. The most stubborn pet hair needs Showroom Ready Restoration.",
    priceCents: 23500,
    durationMin: 240,
    componentIds: [...FULL_INT_IDS],
    // "Most popular" is this one: it is what people book most (Elijah, December 22).
    featured: true,
    sortOrder: 2
  },
  {
    // Elijah, November 11 to 13: Full Interior + Steam as its own package, the
    // lead offer. Its price is Full plus the $80 steam that Full gets, so the
    // steam extra on Full and this package always cost the same.
    id: "full-steam-interior",
    slug: "full-steam-interior",
    name: "Full Interior + Steam",
    category: "interior",
    tagline: "Full Interior with the whole cabin steam cleaned.",
    note: "Everything in Full Interior, then the whole vehicle steamed: every safe surface steam cleaned and scrubbed with heat rather than chemicals, into the seams and seat rails that no cloth reaches. Light stain extraction is included, for stains near the surface. The heat kills many of the bacteria it reaches and most surfaces dry quickly. It does NOT guarantee a stain comes out completely or repair damage. Set-in stains that have soaked into the padding want the Deep stain treatment extra, and lingering smells want the Ozone Odor Reset.",
    notIncluded: ["Every stain gone completely: stains usually improve more than with Full Interior, but some still only fade", "Repairing tears, burns or worn out material"],
    tip: "Deep stains or smells? Add the Deep stain treatment or the Ozone Odor Reset.",
    priceCents: 31500,
    // Steam counts as an hour on top of Full here (Elijah, November 12).
    durationMin: 300,
    componentIds: [...FULL_INT_IDS, "int-steam-full", "int-light-extract"],
    featured: false,
    // Elijah, December 22.
    tag: "Most thorough package",
    sortOrder: 3,
    supersetOf: "full-interior"
  },
  /* ---------------- exterior ---------------- */
  {
    id: "express-exterior",
    slug: "express-exterior",
    name: "Express Exterior",
    category: "exterior",
    tagline: "A quick hand wash and dry.",
    note: "A rinse, hubcaps scrubbed, a gentle hand wash and a towel dry, with the windows and mirrors cleaned. It takes the surface dirt off and it is quick. It does NOT decontaminate or clay the paint, dress the tires, touch the engine bay, or leave any protection behind. The paint will still feel rough to the touch afterwards, because a wash cannot remove what is bonded to it.",
    notIncluded: ["Decontaminating or claying the paint", "Tire dressing", "The engine bay", "Any lasting protection"],
    tip: "Paint still rough to the touch? A wash cannot remove what is bonded to it. Basic or Full can.",
    priceCents: 7500,
    durationMin: 75,
    componentIds: ["ext-rinse-hubcaps", "ext-handwash-gentle", "ext-windows", "ext-towel-dry"],
    featured: false,
    sortOrder: 1
  },
  {
    id: "basic-exterior",
    slug: "basic-exterior",
    name: "Basic Exterior",
    category: "exterior",
    tagline: "A thorough hand wash with wheels and tires done properly.",
    note: "A pre-wash to lift the loose grit before anything touches the paint, bug removal, a proper hand wash, blow dry and towel dry, and the wheels done properly: hubcaps, tires and wheel wells scrubbed, then tires dressed. It does NOT decontaminate or clay the paint, remove water spotting, clean the engine bay, or leave a ceramic wax sealant on it. The paint is clean but still not smooth, and there is no lasting protection. That is the step up to Full.",
    notIncluded: ["Decontaminating or claying the paint", "Removing water spotting", "The engine bay", "A ceramic wax sealant"],
    tip: "Want smooth, protected paint? That is the step up to Full Exterior.",
    priceCents: 12500,
    durationMin: 120,
    componentIds: [...BASIC_EXT_IDS],
    featured: true,
    sortOrder: 2
  },
  {
    id: "full-exterior",
    slug: "full-exterior",
    name: "Full Exterior",
    category: "exterior",
    tagline: "A deeper clean for the paint, plus the engine bay. We finish with a ceramic wax sealant.",
    note: "Everything in Basic, then the paint is actually decontaminated: iron and fallout dissolved chemically, a clay towel to shear off what is left, hard water spotting treated, the engine bay cleaned and protected, and a ceramic wax sealant applied so water beads and dirt struggles to stick. It does NOT correct the paint. Swirl marks, scratches and etching stay exactly as they are, and the sealant goes on over the top of them.",
    notIncluded: ["Correcting swirl marks, scratches or etching"],
    priceCents: 24500,
    durationMin: 240,
    componentIds: [
      ...BASIC_EXT_IDS,
      "ext-paint-decon",
      "ext-clay-towel",
      "ext-water-spot",
      "ext-engine-bay",
      "ext-ceramic"
    ],
    featured: false,
    sortOrder: 3,
    supersetOf: "basic-exterior"
  },
  {
    id: "showroom-exterior",
    slug: "showroom-exterior",
    // Renamed from "Showroom Ready (Paint Correction and Protection)" (Elijah,
    // November 12; Emmett, November 14). The id stays, so old links still open.
    name: "Paint Correction and Protection",
    category: "exterior",
    // Everything in Full Exterior, then a required correction or coating
    // tier on top. The base here is the Full Exterior work; the tier adds its
    // own price and hours. See CORRECTION_TIERS in ./addons.ts.
    tagline: "Everything in Full Exterior, plus machine polishing and a ceramic coating.",
    note: "Everything in Full Exterior, then the paint is machine corrected and a durable ceramic coating goes on the paint, wheels, plastic trim and glass. How much correction depends on the tier you pick below. It does NOT repair physical damage. Dents, rock chips and any scratch deep enough to have gone through the clear coat cannot be polished out, because correction removes a little clear coat, it does not add any. We will tell you what will and will not come out before we start.",
    notIncluded: ["Repairing dents, rock chips or scratches through the clear coat"],
    tip: "We will tell you what will and will not come out before we start.",
    priceCents: 24500,
    durationMin: 240,
    requiresCorrectionTier: true,
    // Not taking these yet. Listed with a price and an explanation so people
    // can see it is coming and say they want it.
    comingSoon: true,
    comingSoonNote: "We don\u2019t offer this yet. Leave your details and we\u2019ll tell you first when we do.",
    schedulingDurationMin: 480,
    componentIds: [
      ...BASIC_EXT_IDS,
      "ext-paint-decon",
      "ext-clay-towel",
      "ext-water-spot",
      "ext-engine-bay",
      "ext-ceramic"
    ],
    featured: false,
    sortOrder: 4,
    supersetOf: "full-exterior",
    pricePlus: true
  }
];
var SEED_CATALOG = {
  components: Object.fromEntries(COMPONENTS.map((x) => [x.id, x])),
  packages: PACKAGES
};
function packagesFor(category) {
  return SEED_CATALOG.packages.filter((p) => p.category === category).sort((a, b) => a.sortOrder - b.sortOrder);
}
var LEGACY_PACKAGES = {
  "showroom-interior": { packageId: "full-interior", addons: [{ addonId: "showroom-restoration", tierId: "std" }] }
};
function upgradeLegacy(packageIds, addons) {
  const ids = [];
  const extra = [];
  for (const id of packageIds) {
    const to = LEGACY_PACKAGES[id];
    if (!to) {
      ids.push(id);
      continue;
    }
    if (!ids.includes(to.packageId)) ids.push(to.packageId);
    for (const a of to.addons) if (!addons.some((x) => x.addonId === a.addonId) && !extra.some((x) => x.addonId === a.addonId)) extra.push(a);
  }
  return { packageIds: ids, addons: [...addons.map((a) => ({ addonId: a.addonId, tierId: a.tierId })), ...extra] };
}
function findPackage(id) {
  return SEED_CATALOG.packages.find((p) => p.id === id);
}
function vehicleSize(id) {
  return VEHICLE_SIZES.find((v) => v.id === id);
}

// lib/catalog/addons.ts
var CORRECTION_ADD_CENTS = {
  coatingOnly: 55e3,
  /** Upgrade from the standard 3 to 5 year coating to a 7 year one. */
  sevenYear: 15e3,
  oneStep: 85e3,
  twoStep: 149500,
  threeStep: 225e3
};
var CORRECTION_SOON = "Temporarily unavailable.";
var GLASS_BASE_CENTS = 5e3;
var GLASS_PANE_CENTS = 5e3;
var glassCents = (panes) => GLASS_BASE_CENTS + panes * GLASS_PANE_CENTS;
var ADDONS = [
  /* ---------------- interior ---------------- */
  {
    id: "pet-hair",
    name: "Pet Hair Removal",
    scope: "interior",
    icon: "paw",
    description: "Seats, carpets, and every crevice it has worked its way into.",
    note: "Pet hair does not vacuum out once it has woven into fabric. It gets lifted mechanically first, with rubber tools and a horsehair brush that drag the fibers back out of the weave, then vacuumed and gone over again. The second pass is where most of it actually comes out.",
    tiers: [
      {
        id: "std",
        label: "Pet hair removal",
        priceCents: 5e3,
        durationMin: 60,
        asterisk: "Starting price"
      }
    ]
  },
  {
    id: "stain",
    name: "Stain Treatment",
    scope: "interior",
    icon: "droplet",
    description: "Breaks down stains that sit deeper than normal cleaning reaches. Two levels.",
    note: "A stain is either sitting on the fibers or has soaked into them. Treatment breaks the bond so it can be agitated loose and wiped away, which deals with what is on the surface. The deep treatment goes further: heat and moisture draw what has soaked in back up out of the padding, and an extractor takes it away rather than pushing it deeper. That is why the deeper option costs more time, not just more product. Full Interior + Steam already includes light stain extraction; this is for the stains that need more than that. How much of a stain lifts depends on what it is, how long it has set and the fabric, so we never promise it all comes out.",
    tiers: [
      {
        id: "minor",
        label: "Surface stain treatment",
        priceCents: 5e3,
        durationMin: 60,
        // No removal promises (Elijah, team brief 7.1, November 11): it said
        // "Removes 70 to 90% of the stain".
        description: "Treatment, scrubbing and wiping, to lift as much of the stain as the fabric allows."
      },
      {
        id: "major",
        label: "Deep stain treatment",
        priceCents: 1e4,
        durationMin: 120,
        // It said "Removes 90 to 100% of the stain" (team brief 7.1).
        description: "Treatment, scrubbing, upholstery extraction and 250 degree steam, to lift as much of a set-in stain as the fabric allows."
      }
    ]
  },
  {
    id: "steam",
    name: "Full Vehicle Steam Treatment",
    scope: "interior",
    icon: "steam",
    description: "Every safe surface steam cleaned and scrubbed.",
    note: "Steam cleans with heat rather than chemicals. It softens grease and grime so it wipes off instead of being scrubbed at, gets into the seams and seat rails that no cloth reaches, and the heat kills many of the bacteria it reaches. Most surfaces dry quickly because there is very little water involved.",
    // $80 with Full Interior (Full + Steam $305 at today's $225), $115 on any
    // other package (Elijah, November 13).
    tiers: [{ id: "std", label: "Full vehicle", priceCents: 11500, withPackage: { "full-interior": 8e3 }, durationMin: 90 }],
    // Already in Full Interior + Steam and in Showroom Ready Restoration.
    includedIn: {
      packageIds: ["full-steam-interior"],
      addonIds: ["showroom-restoration"],
      message: "Already included: the whole cabin is steamed in this detail."
    }
  },
  {
    // The old $395 Showroom Ready package, as an add-on (Elijah, November 12
    // and 13; Emmett, November 14): $445 and up in total with Full Interior,
    // steam included, so it is $210 on Full and $130 on Full Interior + Steam.
    // About 3 hours more. Elijah does it himself (work "restoration", which
    // only the owner's DETAILERS entry does).
    id: "showroom-restoration",
    name: "Showroom Ready Restoration",
    scope: "interior",
    icon: "restore",
    description: "Everything in Full, taken as far as an interior goes.",
    note: "The whole cabin steam cleaned, engrained fibers lifted out individually rather than vacuumed at, floor mats given a water resistant treatment, and a ceramic coating on the trim and on the interior metal and paint so it stays this way. It does NOT repair damage: tears, burns, cracked trim and worn out material stay as they are. It makes everything that is there as good as it can get.",
    tiers: [
      {
        id: "std",
        label: "Restoration",
        priceCents: 21e3,
        withPackage: { "full-interior": 21e3, "full-steam-interior": 13e3 },
        totalWith: "full-interior",
        durationMin: 180,
        asterisk: "Starting price"
      }
    ],
    requiresAnyPackageId: ["full-interior", "full-steam-interior"],
    requirementMessage: "Showroom Ready Restoration builds on a Full Interior. Pick Full Interior or Full Interior + Steam first.",
    work: "restoration"
  },
  {
    id: "ozone",
    name: "Ozone Odor Reset",
    scope: "interior",
    icon: "molecule",
    description: "Ozone reaches smells other methods can't, like in the vents and headliner.",
    note: "A generator converts the oxygen in the air (O2) into ozone (O3). That extra atom is unstable, so it breaks away and can oxidize odor molecules and smoke residue. Because it works as a gas it reaches the vents and headliner that wiping cannot. It then reverts to ordinary oxygen. The vehicle is closed up while it runs and aired out afterwards. Nobody is in the car while the ozone runs, and we air it out before you get back in. How much it helps depends on the smell and how long it has set in. It has to be paired with a stain treatment, or with a Full Interior or above, because ozone cannot remove what is still soaked into the fabric.",
    tiers: [{ id: "std", label: "Ozone treatment", priceCents: 5e3, durationMin: 60 }],
    // Ozone attacks what is left in the air and the plastics. Running it over
    // material that has not been extracted first mostly wastes the customer's
    // money, so it is gated rather than merely discouraged.
    requiresAnyPackageId: ["full-interior", "full-steam-interior"],
    requiresAnyAddonTier: [{ addonId: "stain", tierIds: ["minor", "major"] }],
    requirementMessage: "Ozone needs the source removed first. Pair it with a stain treatment, or add it to a Full Interior or Full Interior + Steam."
  },
  {
    id: "seat-removal",
    name: "Seat Removal",
    scope: "interior",
    icon: "seat",
    description: "Front seats out, the floor underneath cleaned properly, then refitted.",
    note: "The worst of an interior collects under the seats, where a vacuum wand cannot reach past the rails. The battery is disconnected first so the airbag sensors in the seat are safe to unplug, the seats come out on their bolts, and the whole floor is cleaned properly before they go back in and get torqued to spec.",
    tiers: [{ id: "std", label: "Front seats out", priceCents: 1e4, durationMin: 120 }]
  },
  /* ---------------- glass ---------------- */
  // Elijah, December 22: "$50 per window (of a door), $250 for 4 windows and a
  // [back] glass, and front glass starting at $195", taken all year. The same
  // price on any size of vehicle (glassOnly below). Times are worked out from
  // one past job: the $250 set held two hours.
  // work "restoration": the owner's alone, until Elijah says otherwise.
  {
    id: "glass-windows",
    name: "Glass Water Spots: Side and Back Windows",
    scope: "glass",
    icon: "glass",
    description: "Hard water spots polished out of the outside of the glass by machine.",
    note: "Old water spots etch into the glass itself, which is why no cleaner takes them off. We work the glass with a polisher, a glass pad and a very fine paste, which sands the surface smooth again. Very deep marks can stay, and we tell you before we start.",
    work: "restoration",
    tiers: [
      { id: "one", label: "1 door window", priceCents: glassCents(1), durationMin: 30 },
      { id: "two", label: "2 door windows", priceCents: glassCents(2), durationMin: 60 },
      { id: "three", label: "3 door windows", priceCents: glassCents(3), durationMin: 75 },
      { id: "four", label: "4 door windows", priceCents: glassCents(4), durationMin: 105 },
      // The back glass counts as one more window (Elijah, December 24: pick how
      // many windows, then check the back or front glass).
      { id: "back", label: "Back glass", priceCents: glassCents(1), durationMin: 30 },
      { id: "one-back", label: "1 door window and the back glass", priceCents: glassCents(2), durationMin: 60, mix: true },
      { id: "two-back", label: "2 door windows and the back glass", priceCents: glassCents(3), durationMin: 75, mix: true },
      { id: "three-back", label: "3 door windows and the back glass", priceCents: glassCents(4), durationMin: 105, mix: true },
      { id: "four-back", label: "4 door windows and the back glass", priceCents: glassCents(5), durationMin: 120 }
    ]
  },
  {
    id: "glass-windshield",
    name: "Glass Water Spots: Windshield",
    scope: "glass",
    icon: "windshield",
    description: "Hard water spots polished out of the front glass by machine.",
    note: "The windshield is the biggest piece of glass on your car, so it takes the most polishing. The price shown is where it starts. Bad spots can cost more, and we'll tell you the exact price before we start.",
    work: "restoration",
    tiers: [{ id: "std", label: "Windshield", priceCents: 19500, durationMin: 90, asterisk: "Starting price" }]
  },
  /* ---------------- exterior ---------------- */
  {
    id: "scratch-reduction",
    name: "Scratch and Ding Reduction",
    scope: "exterior",
    icon: "scratch",
    description: "Small nicks, dings and scratches reduced, not a full correction.",
    note: "Spot work on the places you point out, rather than a panel by panel correction of the whole vehicle. The area is cleaned and decontaminated, then the paint immediately around the mark is levelled with a compound and refined back to gloss so the scratch stops catching light. How much comes out depends entirely on depth. If you can catch a fingernail in it, it has gone through the clear coat, and nothing brings that back, because correction removes a little clear coat and cannot add any. Anything shallower usually disappears or drops to almost invisible. We will walk the car with you and tell you which of yours is which before we start.",
    // A full correction tier already levels the whole vehicle, so charging
    // for spot work on top of it is charging twice for the same pass.
    includedIn: {
      packageIds: ["showroom-exterior"],
      message: "Already covered by the correction tier on Paint Correction and Protection."
    },
    // Off the menu until the correction setup is built out. Listed with its
    // price rather than hidden, so someone who wants it can say so and be
    // first in the queue when it opens.
    unavailable: true,
    unavailableNote: "Not available yet. We are building up to machine correction work, and this opens with it.",
    tiers: [
      {
        id: "std",
        label: "Spot correction",
        priceCents: 15e3,
        durationMin: 120,
        asterisk: "Starting price"
      }
    ]
  },
  {
    id: "headlight",
    name: "Headlight Restoration",
    // An add-on to an interior all year (Elijah, December 22, the Google words:
    // "You can add it to an exterior or an interior").
    scope: "interior",
    alsoOn: "exterior",
    icon: "headlight",
    description: "Yellowing sanded off, clarity polished back, then ceramic coated.",
    note: "Headlights yellow because UV breaks down the factory coating on the outside of the plastic. Polishing alone buffs the haze off but leaves the plastic bare, so it clouds again within months. Sanding takes the damaged layer off properly, progressively finer grits bring the clarity back, and a ceramic coating replaces the UV protection that failed in the first place.",
    tiers: [{ id: "std", label: "Both headlights", priceCents: 7500, durationMin: 90 }]
  },
  {
    id: "tire-rim-shine",
    name: "Tire and Rim Shine",
    scope: "exterior",
    icon: "wheel",
    description: "Brake dust dissolved off the rims, tires cleaned and dressed.",
    note: "Brake dust is not dirt, it is hot metal particles that embed themselves into the wheel finish. A dedicated cleaner dissolves the iron so it rinses off instead of being scrubbed in, then the tire gets a dressing that blocks UV, which is what causes the browning and cracking on sidewalls.",
    includedIn: {
      packageIds: ["basic-exterior", "full-exterior", "showroom-exterior"],
      message: "Already included from Basic Exterior up. No need to add it."
    },
    tiers: [{ id: "std", label: "All four", priceCents: 4500, durationMin: 30 }]
  },
  {
    id: "paint-decon",
    name: "Paint Decontamination",
    scope: "exterior",
    icon: "spray",
    description: "Chemical decontamination to strip embedded iron and fallout.",
    note: "Paint that still feels rough after a wash is holding contamination the soap cannot lift: rail dust, industrial fallout and brake particles that have bonded to the clear coat. An iron remover dissolves them chemically. Skipping this before any polish or coating means grinding those particles into the paint.",
    includedIn: {
      packageIds: ["full-exterior", "showroom-exterior"],
      message: "Already included in Full Exterior. No need to add it."
    },
    tiers: [{ id: "std", label: "Full vehicle", priceCents: 4500, durationMin: 45 }]
  },
  {
    id: "clay-bar",
    name: "Clay Bar or Clay Towel",
    scope: "exterior",
    icon: "bar",
    description: "Lifts what chemical decon leaves behind, across every panel.",
    note: "Chemical decon handles metal particles; clay handles everything else, like overspray, tree sap residue and road film. It shears the bonded contamination off the surface as it glides, always on a wet panel so nothing gets dragged. The paint goes from feeling like fine sandpaper to feeling like glass.",
    includedIn: {
      packageIds: ["full-exterior", "showroom-exterior"],
      message: "Already included in Full Exterior. No need to add it."
    },
    // Claying paint that has not been chemically decontaminated first drags
    // bonded iron across the clear coat, so the two are sold together, the
    // same way ozone is gated behind stain work.
    requiresAnyAddonTier: [{ addonId: "paint-decon", tierIds: ["std"] }],
    requirementMessage: "Clay goes on after the chemical decontamination, never before it. Add Paint Decontamination first, or step up to Full Exterior, which includes both.",
    tiers: [{ id: "std", label: "All panels", priceCents: 3500, durationMin: 60 }]
  },
  {
    id: "hard-water",
    name: "Hard Water Spot Removal",
    scope: "exterior",
    icon: "spots",
    description: "For etched sprinkler and well water spotting on paint. Glass is its own service.",
    note: "Hard water leaves dissolved minerals behind when it dries, and in sun those minerals etch a ring into the clear coat. Caught early a mild acid dissolves them off. Left long enough the etching is physical damage in the paint and needs polishing out, which is a correction job rather than this one.",
    includedIn: {
      packageIds: ["full-exterior", "showroom-exterior"],
      message: "Already included in Full Exterior. No need to add it."
    },
    tiers: [{ id: "std", label: "Full vehicle", priceCents: 5e3, durationMin: 60 }]
  },
  {
    id: "engine-bay",
    name: "Engine Bay Detail",
    scope: "exterior",
    icon: "engine",
    description: "Degreased by hand, blown dry, then dressed and protected.",
    note: "Sensitive electronics get covered first, then a degreaser is left to dwell and agitated by hand rather than blasted with a pressure washer, which is how water finds its way into connectors. Everything is blown dry and the plastics and hoses get a dressing that stops them fading and cracking under engine heat.",
    includedIn: {
      packageIds: ["full-exterior", "showroom-exterior"],
      message: "Already included in Full Exterior. No need to add it."
    },
    tiers: [{ id: "std", label: "Engine bay", priceCents: 5e3, durationMin: 30 }]
  },
  {
    id: "ceramic-sealant",
    // "Ceramic Wax Sealant", never "Ceramic Coating". Those are months against
    // years of durability and hundreds of dollars apart, and the industry
    // blurs the two constantly.
    name: "Ceramic Wax Sealant",
    scope: "exterior",
    icon: "shield",
    description: "Six months of gloss and beading. A sealant, not a ceramic coating.",
    note: "A sprayable ceramic infused wax that bonds to the clear coat and leaves a slick, hydrophobic layer. Water beads and rolls off instead of sheeting and drying into spots, and dirt struggles to key onto the surface, so the car stays cleaner between washes. This is not a ceramic coating: a coating cures hard, lasts years, and needs the paint corrected first. This goes on in under an hour, lasts about six months, and can be topped up whenever you like.",
    includedIn: {
      packageIds: ["full-exterior", "showroom-exterior"],
      message: "Already included in Full Exterior. No need to add it."
    },
    tiers: [{ id: "std", label: "Full vehicle", priceCents: 3500, durationMin: 45 }]
  },
  {
    id: "ceramic-coating",
    name: "Ceramic Coating",
    scope: "exterior",
    icon: "gem",
    description: "3 to 5 years of protection with proper maintenance, bonded to the clear coat.",
    note: "A real coating cures into a hard glass-like layer chemically bonded to the clear coat, which is why it lasts years rather than months. It also locks in whatever the paint looks like at the time, so any swirls underneath are sealed in with it. That is why coatings are sold with correction rather than on their own, and why this one lives inside Paint Correction and Protection.",
    unavailable: true,
    unavailableNote: "Not available yet. A coating needs the paint corrected first, so it opens together with Paint Correction and Protection.",
    tiers: [
      {
        id: "std",
        label: "3 to 5 year coating, no correction",
        priceCents: CORRECTION_ADD_CENTS.coatingOnly,
        durationMin: 300
      },
      {
        id: "7yr",
        label: "7 year coating, no correction",
        priceCents: CORRECTION_ADD_CENTS.coatingOnly + CORRECTION_ADD_CENTS.sevenYear,
        // A longer life coating is a thicker, harder product with a longer
        // cure, not the same bottle sold twice.
        durationMin: 360
      }
    ]
  },
  {
    id: "paint-polish",
    name: "Paint Polish",
    scope: "exterior",
    icon: "polisher",
    description: "One machine pass to lift light swirling and bring the gloss back.",
    note: "Swirl marks are thousands of fine scratches in the clear coat, usually from washing. A polish uses an abrasive on a machine pad to level a microscopic amount of clear coat down to the base of those scratches, so they stop catching light. It is removing material, which is why it is done sparingly and by someone who knows how much is there.",
    unavailable: true,
    unavailableNote: CORRECTION_SOON,
    tiers: [
      {
        id: "std",
        label: "1 step, with coating",
        priceCents: CORRECTION_ADD_CENTS.oneStep,
        durationMin: 12 * 60
      }
    ]
  },
  {
    id: "paint-correction",
    name: "Paint Correction",
    scope: "exterior",
    icon: "correct",
    description: "Multi stage cutting and refining for deeper defects and etching.",
    note: "Correction is polishing taken further: a cutting compound removes the defect, then progressively finer passes remove the haze the cutting itself leaves behind. Two and three stage work is how you get a finish that holds up under direct light rather than only looking right in the shade.",
    unavailable: true,
    unavailableNote: CORRECTION_SOON,
    tiers: [
      {
        id: "two-step",
        label: "2 step, with coating",
        priceCents: CORRECTION_ADD_CENTS.twoStep,
        durationMin: 18 * 60
      },
      {
        id: "three-step",
        label: "3 to 4 step, with coating",
        priceCents: CORRECTION_ADD_CENTS.threeStep,
        durationMin: 30 * 60
      }
    ]
  }
];
function fromCents(a) {
  const priced = a.tiers.filter((t) => t.priceCents !== null).map((t) => t.priceCents);
  return priced.length ? Math.min(...priced) : Number.POSITIVE_INFINITY;
}
function addonsFor(scope) {
  return ADDONS.filter((a) => a.scope === scope).sort((x, y) => fromCents(x) - fromCents(y));
}
function tierPriceFor(tier, packageIds = []) {
  if (tier.withPackage) {
    for (const id of packageIds) if (tier.withPackage[id] !== void 0) return tier.withPackage[id];
  }
  return tier.priceCents;
}
function glassOnly(packageIds, addonIds) {
  return !packageIds.length && addonIds.length > 0 && addonIds.every((id) => findAddon(id)?.scope === "glass");
}
function findAddon(id) {
  return ADDONS.find((a) => a.id === id);
}
function isUnpriced(a) {
  return a.tiers.every((t) => t.priceCents === null);
}
function isSelectable(a) {
  return !a.unavailable && !isUnpriced(a);
}
function unavailableReason(a) {
  if (a.unavailable) return a.unavailableNote ?? "Temporarily unavailable.";
  if (isUnpriced(a)) return "Price on request, ask us and we will quote it.";
  return null;
}
var COATING_COVERAGE = "Every coating covers the whole vehicle: paint, wheels, plastic trim and glass.";
var COATING_EXPLAINER = {
  heading: "What is a ceramic coating?",
  body: "A liquid polymer that chemically bonds to your clear coat and cures into a hard, glass-like layer. It is not a wax sitting on top that washes away in a few months, it becomes part of the surface and stays there for years.",
  does: [
    "Makes the paint strongly hydrophobic, so water beads up and rolls off instead of sheeting and drying into spots",
    "Keeps dirt, brake dust and road film from keying into the surface, so the car stays cleaner between washes and washes far faster",
    "Blocks UV, which is what oxidizes and fades paint over time",
    "Resists the things that actually etch paint: bird droppings, bug guts, tree sap, road salt",
    "Adds real depth and gloss, and holds it rather than dulling after a month"
  ],
  doesNot: [
    "Stop rock chips. Nothing you can apply to paint does; a coating is microns thick and a stone at highway speed is not going to notice it",
    "Prevent dents, door dings or scratches deep enough to reach the clear coat",
    "Remove defects that are already there. Whatever the paint looks like when it goes on is what gets sealed in, which is why correction comes first",
    "Mean you never wash the car again. It means washing is quicker and the results last"
  ],
  /**
   * Answers "why does it cost that much" before it is asked. Almost all of
   * the price is hours, and correction cannot be rushed: it is levelling
   * paint by hand, in passes, checking under lights between each one.
   */
  // The hours are the Full Exterior base plus each tier's addMin, read when
  // used (a getter: CORRECTION_TIERS is defined below). They were typed in as
  // 9, 16, 22 and 34, which matched only until either number moved.
  get timing() {
    const h = correctionHours;
    return [
      `Coating only, about ${h("coating-only")} hours. Wash, decontaminate, clay, panel wipe, then apply and level the coating by hand and let it cure.`,
      `1 step correction, about ${h("one-step")} hours, usually across two days.`,
      `2 step correction, about ${h("two-step")} hours, two to three days.`,
      `3 to 4 step correction, about ${h("three-step")} hours, three to four days.`
    ];
  },
  timingNote: "Nearly all of that is labour. Correction is levelling paint by hand, one pass at a time, checking under inspection lighting between each, and hard paint can add another 20 to 30% on top. The coating itself then has to be applied and levelled panel by panel before it flashes.",
  why: "Worth it if you keep your vehicles a while, park outside, or are tired of the paint looking tired. If you are about to sell, or the car lives in a garage and rarely gets dirty, a sealant is usually the better value."
};
function correctionHours(id) {
  const base = SEED_CATALOG.packages.find((p) => p.id === "full-exterior");
  const tier = CORRECTION_TIERS.find((t) => t.id === id);
  if (!base || !tier) throw new Error(`correction hours: no ${base ? id : "full-exterior"}`);
  return Math.round((base.durationMin + tier.addMin) / 60);
}
var CORRECTION_TIERS = [
  {
    id: "coating-only",
    label: "Ceramic coating only",
    addCents: CORRECTION_ADD_CENTS.coatingOnly,
    addMin: 5 * 60,
    result: "3 to 5 years of protection, no correction",
    detail: "Panel wipe, then coating applied and levelled by hand across paint, wheels, plastic trim and glass, and left to cure. Existing swirls and scratches stay as they are, sealed under the coating.",
    asterisk: true
  },
  {
    id: "one-step",
    label: "1 step paint correction, then coating",
    addCents: CORRECTION_ADD_CENTS.oneStep,
    addMin: 12 * 60,
    result: "Looks perfect from about 5 feet away",
    detail: (
      // No removal percentages (team brief 7.1): it said "Removes roughly 60 to 70% of visible defects".
      "One cutting and finishing pass for light swirling and haze, then the coating goes on. Deeper scratches can stay."
    ),
    asterisk: true
  },
  {
    id: "two-step",
    label: "2 step paint correction, then coating",
    addCents: CORRECTION_ADD_CENTS.twoStep,
    addMin: 18 * 60,
    result: "Looks perfect from about 2 feet away",
    detail: (
      // It said "Removes roughly 80 to 90%" (team brief 7.1).
      "A compounding pass to cut deeper defects, then a refining pass to bring the gloss back, then the coating. How much comes out depends on the paint."
    ),
    asterisk: true
  },
  {
    id: "three-step",
    label: "3 to 4 step paint correction, then coating",
    addCents: CORRECTION_ADD_CENTS.threeStep,
    addMin: 30 * 60,
    // It said "Removes 90%+ of all defects" (team brief 7.1).
    result: "Our most thorough correction, reflective trim included",
    detail: "Heavy cut, refine, then a final jewelling pass under inspection lighting before coating, with a fourth pass where the paint needs it. Reflective trim is corrected and coated alongside the paint. This is show car work and runs across several days.",
    asterisk: false
  }
];
var COATING_TERMS = [
  { id: "3yr", label: "3 to 5 year", addCents: 0, asterisk: true },
  { id: "7yr", label: "7 year", addCents: CORRECTION_ADD_CENTS.sevenYear, asterisk: true },
  { id: "10yr", label: "10 year", addCents: 3e4, asterisk: true }
];
var CORRECTION_RULES = {
  /**
   * Temporary. Elijah is not ready to take these at short notice, so they sit
   * two weeks out. Set to 0 to remove the delay entirely without touching
   * anything else.
   */
  minLeadDays: 14,
  /** Correction runs across days, so it starts on a weekend morning. */
  weekendOnly: true,
  allowedStartsMin: [8 * 60, 10 * 60],
  /**
   * Kept for the shape of an old booking record. NOT used for scheduling any
   * more: a long job is planned across consecutive days by planDays in
   * lib/availability/multiDay.ts, rather than having its first morning
   * booked and the rest left to a phone call.
   */
  firstDayMin: 8 * 60,
  garageRequired: true,
  canopyCents: 5e3,
  canopyNote: "Correction and coating need a controlled space: no direct sun, no wind, no dust settling on wet coating. If you do not have a garage we bring a canopy.",
  asteriskNote: "With proper maintenance: washing the vehicle monthly at minimum, and refreshing the coating with a sacrificial sealant annually."
};
var MAINTENANCE_PLAN = {
  id: "maintenance-plan",
  name: "Coating Maintenance Plan",
  monthlyCents: 14900,
  monthsFreeOnAnnual: 1,
  annualCents: 14900 * 11,
  includes: [
    "Monthly pre-wash and hand wash",
    "Bug remover",
    "Decontamination",
    "Wheel and tire clean",
    "Sealant application twice a year"
  ]
};
function findCorrectionTier(id) {
  return CORRECTION_TIERS.find((t) => t.id === id);
}
function findCoatingTerm(id) {
  return COATING_TERMS.find((t) => t.id === id);
}

// ../config/ad-offers.json
var ad_offers_default = {
  _read_me: [
    "One-offer booking pages for paid ads: one page, one service, one price. web/scripts/render-offers.mjs builds each page from web/templates/offer.html; the form, the price and the server all read this file.",
    "active: false means OFF. The page isn't published on the live site (previews still show it) and the server refuses the offer. Set it to true and deploy to start; back to false to stop.",
    "Each offer: id (never change it once an ad runs), page (the address: lp-full-interior is 513autoclean.com/lp-full-interior; it must start with lp-), name (what the ad calls it), package (the service it books, an id from the price list), priceDollars (the offer price; leave it out to charge the package's normal price), lead (one line under the heading), includes (which of the package's own checklist lines to show), words (optional: plainer lines to show instead of those, on this page only), notIncluded (optional: lines to show instead of the package's own not-included list), photo (a before and after pair already in the gallery).",
    "The usual price is never typed here: it is the package's own price in the price list. An offer must cost less than that, or the build stops.",
    "The price covers any standard size vehicle. The form asks one thing, whether it has a third row; yes adds the price list's Large size extra (the same as on the website; owner, December 22). The calendar holds the time a large one needs either way. Travel, tax and early or late times are added the same way as on any booking. There is no rush fee on an offer (owner, December 22). Promo codes, extras and second vehicles don't combine with an offer.",
    "termsCoverPhotos: true means agreeing to the terms on an ad page also covers photos and video: that box starts ticked under See more details, and terms section 10 says so (render-legal.mjs writes it from this switch). Booking texts and marketing texts are always their own boxes and always start unticked (owner, December 22)."
  ],
  termsCoverPhotos: true,
  offers: [
    {
      id: "standard-interior",
      page: "lp-standard-interior",
      name: "Standard Interior",
      package: "basic-interior",
      active: false,
      lead: "A straightforward interior clean at your home or work.",
      includes: ["int-blowout", "int-mats-clean", "int-surfaces"],
      photo: "audi-seat"
    },
    {
      id: "full-interior",
      page: "lp-full-interior",
      name: "Full Interior",
      package: "full-interior",
      priceDollars: 199,
      active: false,
      lead: "A full interior detail at your home or work.",
      includes: ["int-vac-deep", "int-shampoo", "int-mats-dress", "int-glass", "int-jams", "int-crevice"],
      words: ["Thorough vacuum", "Scrub upholstery", "Treat and reduce minor stains", "Wash mats", "Clean glass", "Clean door jambs", "Brush detail crevices"],
      photo: "back-seat-toys"
    },
    {
      id: "full-interior-steam",
      page: "lp-full-interior-steam",
      name: "Full Interior with Steam",
      package: "full-steam-interior",
      priceDollars: 299,
      active: false,
      lead: "A full interior detail with steam, at your home or work.",
      includes: ["int-steam-full", "int-vac-deep", "int-shampoo", "int-mats-dress", "int-leather", "int-glass", "int-jams"],
      words: ["Full upholstery and applicable trim steam treatment", "Thorough vacuum of seats, carpet and trunk", "Scrub upholstery", "Light stain extraction", "Wash and dress floor mats", "Condition leather", "Clean glass", "Clean door jambs"],
      notIncluded: ["Every stain gone completely: stains usually improve more than with Full Interior, but some still only fade", "Repairing tears, burns or worn out material"],
      photo: "audi-seat"
    }
  ]
};

// lib/catalog/offers.ts
var FIELDS = ["id", "page", "name", "package", "priceDollars", "active", "lead", "includes", "words", "notIncluded", "photo"];
function checkOffers(input) {
  const bad = (where, what) => {
    throw new Error(`config/ad-offers.json: ${where}: ${what}`);
  };
  const list = input?.offers;
  if (!Array.isArray(list)) return bad("offers", "must be a list");
  const ids = /* @__PURE__ */ new Set();
  const pages = /* @__PURE__ */ new Set();
  return list.map((entry, i) => {
    const o = entry ?? {};
    const where = typeof o["id"] === "string" ? o["id"] : `offer ${i + 1}`;
    for (const k of Object.keys(o)) if (!FIELDS.includes(k)) bad(where, `unknown field "${k}" (use ${FIELDS.join(", ")})`);
    const text = (k) => {
      const v = o[k];
      return typeof v === "string" && v.trim() ? v.trim() : bad(where, `needs ${k}`);
    };
    const id = text("id");
    const page = text("page");
    if (!/^[a-z0-9-]{1,40}$/.test(id)) bad(where, "id must be lowercase letters, digits and dashes");
    if (!/^lp-[a-z0-9-]+$/.test(page)) bad(where, "page must start with lp-");
    if (ids.has(id) || pages.has(page)) bad(where, "this id or page is listed twice");
    ids.add(id);
    pages.add(page);
    if (typeof o["active"] !== "boolean") bad(where, "active must be true or false");
    const pkg = findPackage(text("package")) ?? bad(where, `no package called "${String(o["package"])}"`);
    if (pkg.comingSoon) bad(where, `${pkg.name} can't be booked yet`);
    const usd = o["priceDollars"];
    if (usd !== void 0 && !(typeof usd === "number" && usd > 0 && usd * 100 < pkg.priceCents)) {
      bad(where, `priceDollars must be above 0 and below the usual price ($${pkg.priceCents / 100}); leave it out to charge the usual price`);
    }
    const includes = o["includes"];
    if (!Array.isArray(includes) || !includes.length) return bad(where, "includes must list at least one checklist line");
    for (const c2 of includes) if (!pkg.componentIds.includes(c2)) bad(where, `"${String(c2)}" is not part of ${pkg.name}`);
    const lines = (k) => {
      const v = o[k];
      if (v === void 0) return void 0;
      return Array.isArray(v) && v.length && v.every((t) => typeof t === "string" && t.trim()) ? v : bad(where, `${k} must be a list of lines`);
    };
    const words = lines("words");
    const notIncluded = lines("notIncluded");
    return {
      id,
      page,
      name: text("name"),
      packageId: pkg.id,
      priceCents: usd === void 0 ? pkg.priceCents : Math.round(usd * 100),
      extraMin: Math.max(...VEHICLE_SIZES.map((s) => s.extraMin)),
      active: o["active"],
      lead: text("lead"),
      includes,
      ...words ? { words } : {},
      ...notIncluded ? { notIncluded } : {},
      photo: text("photo")
    };
  });
}
var THIRD_ROW_SIZE = VEHICLE_SIZES.reduce((a, b) => b.upchargeCents > a.upchargeCents ? b : a);
var OFFERS = checkOffers(ad_offers_default);
var AD_TERMS_COVER = ad_offers_default.termsCoverPhotos === true;
var liveOffer = (id) => OFFERS.find((o) => o.id === id && o.active);

// lib/catalog/types.ts
function componentsOf(pkg, catalog) {
  return pkg.componentIds.map((id) => catalog.components[id]).filter((c2) => c2 !== void 0);
}

// ../config/scheduling.json
var scheduling_default = {
  _read_me: [
    "Scheduling numbers the booking form and the booking functions both read. A change goes live on the next deploy; a mistake fails the build instead of reaching customers.",
    "minNoticeMinutes: the soonest a booking can start, counted from now (owner, November 10: an hour).",
    "shortNoticeHours: a booking starting sooner than this is a request until a detailer accepts it, in the form, the emails and the calendar title.",
    `arrivalWindowMinutes: how long after the start time we may arrive ("we arrive between 6 and 7pm"). A detailer's own arrivalWindow in DETAILERS overrides it for them.`,
    "driveFallbackMinutes: the one-way drive allowed for when the drive could not be measured.",
    "correctionWeekdays: the days paint correction may start, 0 Sunday to 6 Saturday.",
    "bookAheadDays: how far ahead the form offers times. acceptAheadDays: how far ahead the server accepts one; keep it a little above bookAheadDays.",
    'weekendDays: Friday to Sunday, 0 Sunday to 6 Saturday. On days only Elijah works these wait behind "See more times", and they are the days weekendFeeDollars applies to.',
    "weekendFeeDollars: extra dollars for a start on one of weekendDays. 0 is off. On at $20 since December 22 (owner). It never stacks with the early or late fee: the customer pays the larger of the two. The rush fee is separate and still adds. Paint correction, which only starts on weekends, never pays it. The terms, the FAQ and the form's wording all read this number.",
    "Moved here from code on November 14, 2026 (calendar fix 5), with no change in behaviour."
  ],
  minNoticeMinutes: 60,
  shortNoticeHours: 24,
  arrivalWindowMinutes: 60,
  driveFallbackMinutes: 30,
  correctionWeekdays: [0, 6],
  weekendDays: [5, 6, 0],
  weekendFeeDollars: 20,
  bookAheadDays: 365,
  acceptAheadDays: 400
};

// lib/availability/scheduling.ts
function checkScheduling(input) {
  const o = input ?? {};
  const bad = (field, what) => {
    throw new Error(`config/scheduling.json: ${field}: ${what}`);
  };
  const whole = (field, min, max) => {
    const v = o[field];
    return typeof v === "number" && Number.isInteger(v) && v >= min && v <= max ? v : bad(field, `must be a whole number from ${min} to ${max}`);
  };
  const dayList = (field) => {
    const days = o[field];
    return Array.isArray(days) && days.length && days.every((d) => Number.isInteger(d) && d >= 0 && d <= 6) ? [...new Set(days)].sort() : bad(field, "must be a list of days, 0 Sunday to 6 Saturday");
  };
  const s = {
    minNoticeMinutes: whole("minNoticeMinutes", 0, 7 * 24 * 60),
    shortNoticeHours: whole("shortNoticeHours", 0, 14 * 24),
    arrivalWindowMinutes: whole("arrivalWindowMinutes", 0, 240),
    driveFallbackMinutes: whole("driveFallbackMinutes", 0, 240),
    correctionWeekdays: dayList("correctionWeekdays"),
    weekendDays: dayList("weekendDays"),
    weekendFeeDollars: whole("weekendFeeDollars", 0, 200),
    bookAheadDays: whole("bookAheadDays", 1, 730),
    acceptAheadDays: whole("acceptAheadDays", 1, 800)
  };
  if (s.acceptAheadDays < s.bookAheadDays) bad("acceptAheadDays", "must be at least bookAheadDays, or the server refuses times the form offers");
  return s;
}
var SCHEDULING = checkScheduling(scheduling_default);

// ../config/rush-fee.json
var rush_fee_default = {
  _read_me: [
    "The rush fee: +20% on bookings for the next few days. This file decides how many days.",
    "rushDays counts days from today, today included: 3 = today, tomorrow and the day after; 2 = today and tomorrow; 1 = today only; 0 = no rush fee.",
    "Rules are checked top to bottom and the FIRST one that matches wins. A booking no rule matches gets defaultRushDays.",
    "A rule's 'when' can name any of these (leave one out to match everything):",
    '  sources: where the visit came from, the address it arrived through: "golf" (513autoclean.com/golf), "prestige".',
    '  kinds: "interior", "exterior" or "both": what the whole booking is. "exterior" means exterior work only.',
    "  packages: package ids; matches when ANY of them is booked (maintenance-interior, basic-interior, full-interior, full-steam-interior, express-exterior, basic-exterior, full-exterior, showroom-exterior).",
    "  from / until: dates (YYYY-MM-DD, Cincinnati time, both included). Leave them out and the rule never ends on its own.",
    "The browser and the booking functions both read this file. A change goes live on the next deploy, and a mistake in it fails the build instead of reaching customers.",
    "The exterior-only rule gives the same 2 days as the default today. It stays so that exterior-only bookings keep their own setting if the default changes again.",
    'Change log: November 11, 2026, the owner: exterior-only bookings pay the rush fee for today and tomorrow only; then the default went from 3 days to 2 for every booking. The owner decided golf booklet readers pay the normal rush fee; to waive it for them later, add first: {"name": "Golf booklet readers: no rush fee", "when": {"sources": ["golf"]}, "rushDays": 0}.'
  ],
  defaultRushDays: 2,
  rules: [
    {
      name: "Exterior-only bookings: rush fee for today and tomorrow only",
      when: {
        kinds: [
          "exterior"
        ]
      },
      rushDays: 2
    }
  ]
};

// lib/pricing/rules.ts
var DEFAULT_RULES = {
  mileage: {
    freeMinutes: 10,
    tier1RateCents: 100,
    // $1.00/min
    tier2StartMin: 30,
    tier2BaseCents: 2e3,
    // $20 accumulated at 30 min
    tier2RateCents: 150,
    // $1.50/min
    roundToCents: 500,
    // $5
    roundDownBelowMin: 20,
    roundNearestBelowMin: 30
  },
  surcharge: {
    earlyBeforeMinutes: 10 * 60,
    // before 10:00 (10:00 itself is not premium)
    lateFromMinutes: 18 * 60,
    // 18:00 onward, so a 6:00 PM start IS premium
    timeOfDayBp: 2e3,
    // +20%
    priorityBp: 2e3,
    // +20%
    maxTotalBp: 3e3,
    // 20% each, +30% when both apply
    weekendCents: SCHEDULING.weekendFeeDollars * 100
  },
  // The rush window now comes from config/rush-fee.json (pricing/rush.ts
  // rushWindow), per booking. This is that file's default, kept here so
  // nothing that still reads DEFAULT_RULES.window can disagree with it.
  window: {
    minLeadDays: rush_fee_default.defaultRushDays
  },
  minBookingCents: 1e4,
  comboDiscountCents: 2500,
  // $25 for interior and exterior together
  comboPerVehicle: true,
  additionalVehicleDiscountBp: 2e3,
  // 20% off each vehicle after the first, same visit
  additionalVehicleSeparateVisitBp: 1e3,
  // 10% when it needs its own visit
  addonRateCents: 5e3,
  // $50/hr
  addonMinHours: 1,
  depositBp: 0,
  // no deposit; a card on file confirms the slot
  payInFullDiscountBp: 500,
  // 5% for paying in full at booking
  payAfterMaxCents: 19500,
  // $195
  cancellationFlatFeeCents: 2500,
  // $25
  refundMidWindowBp: 5e3,
  // 50% of deposit
  cancelMidWindowBp: 0,
  // no cancellation fee (owner, December 22)
  cancelLateWindowBp: 0,
  // the same
  lateRescheduleFeeBp: 0,
  // nor for moving one late
  rescheduleCreditDays: 30,
  shortNoticeChangeBp: 2e3,
  // 20%, same as priority booking
  refundFullWindowHours: 72,
  refundMidWindowHours: 24
};
var MAX_BOOKING_CENTS = 75e4;

// ../config/sales-tax.json
var sales_tax_default = {
  _about: [
    "Sales tax: every rate, where it came from, and which states the booking site charges in. Read by web/lib/pricing/tax.ts, which the booking site, the emails and the team app all use. Not tax advice.",
    "rates: 780 is 7.80%. 'from' is the start date of the official table the rate was read in, not the day the county first set it. A coming change goes in as a new row with its own 'from'; the old row stays.",
    "Ohio counties can change on January 1, April 1, July 1 and October 1. Check the map each time, then set 'checked'.",
    "website: true means the booking site charges this state's tax, as it did before December 24, 2026. false: it charges 0 there, from the next deploy.",
    "The team app has its own switches (Settings > Sales tax), off until the owner turns one on.",
    "splitZips cross a county line, so the ZIP alone can't settle the county. Known ones only: there may be more. thefinder.tax.ohio.gov answers by address."
  ],
  checked: "2026-12-24",
  ratesYear: 2026,
  states: {
    OH: {
      name: "Ohio",
      website: true,
      byCounty: true,
      ratesSource: "https://dam.assets.ohio.gov/image/upload/tax.ohio.gov/tax_analysis/tax_data_series/sales_and_use/Salestaxmap.pdf",
      lawSource: "https://codes.ohio.gov/ohio-revised-code/section-5739.01",
      says: "Ohio\u2019s law lists washing, cleaning, waxing, polishing and painting a motor vehicle as taxable. The rate is the county where the work is done.",
      register: "https://gateway.ohio.gov"
    },
    KY: {
      name: "Kentucky",
      website: true,
      byCounty: false,
      ratesSource: "https://apps.legislature.ky.gov/law/statutes/statute.aspx?id=58186",
      lawSource: "https://apps.legislature.ky.gov/law/statutes/statute.aspx?id=58186",
      says: "Kentucky taxes only the services on its list. Car washing and detailing aren\u2019t named, but upholstery cleaning is. Ask before you turn this on.",
      register: "https://taxanswers.ky.gov/Sales-and-Excise-Taxes/Pages/Do-I-Need-to-Register-for-a-Sales-and-Use-Tax-Account.aspx"
    },
    IN: {
      name: "Indiana",
      website: true,
      byCounty: false,
      ratesSource: "https://www.in.gov/dor/business-tax/sales-tax/",
      lawSource: "https://www.in.gov/dor/files/sib15.pdf",
      says: "Indiana\u2019s bulletin for service stations says washes, polishing and waxing aren\u2019t taxed. It doesn\u2019t mention interior cleaning. Ask before you turn this on.",
      register: "https://inbiz.in.gov"
    }
  },
  splitZips: [
    "45140",
    "45241",
    "45244",
    "45245",
    "45249"
  ],
  rates: [
    { state: "OH", county: "hamilton", rateBp: 780, from: "2026-10-01" },
    { state: "OH", county: "butler", rateBp: 650, from: "2026-10-01" },
    { state: "OH", county: "warren", rateBp: 725, from: "2026-10-01" },
    { state: "OH", county: "clermont", rateBp: 675, from: "2026-10-01" },
    { state: "OH", county: "montgomery", rateBp: 750, from: "2026-10-01" },
    { state: "OH", county: "brown", rateBp: 700, from: "2026-10-01" },
    { state: "OH", county: "clinton", rateBp: 725, from: "2026-10-01" },
    { state: "OH", county: "highland", rateBp: 725, from: "2026-10-01" },
    { state: "OH", county: "adams", rateBp: 725, from: "2026-10-01" },
    { state: "OH", county: "preble", rateBp: 725, from: "2026-10-01" },
    { state: "KY", county: "kenton", rateBp: 600, from: "2026-01-01" },
    { state: "KY", county: "campbell", rateBp: 600, from: "2026-01-01" },
    { state: "KY", county: "boone", rateBp: 600, from: "2026-01-01" },
    { state: "IN", county: "dearborn", rateBp: 700, from: "2026-01-01" },
    { state: "IN", county: "franklin", rateBp: 700, from: "2026-01-01" },
    { state: "IN", county: "ripley", rateBp: 700, from: "2026-01-01" }
  ]
};

// lib/pricing/tax.ts
var SALES_TAX = sales_tax_default;
function rateOn(state, county, day, rates = SALES_TAX.rates) {
  const rows = rates.filter((r) => r.state === state && r.county === county).sort((a, b) => a.from.localeCompare(b.from));
  return (rows.filter((r) => r.from <= day).at(-1) ?? rows[0])?.rateBp ?? null;
}
var OHIO_ZIPS = {
  hamilton: "45001 45002 45030 45033 45041 45051 45052 45140 45174",
  butler: "45003 45004 45011 45012 45013 45014 45015 45018 45025 45026 45042 45043 45044 45050 45055 45056 45062 45063 45064 45067 45069 45071",
  warren: "45005 45032 45034 45036 45039 45040 45054 45065 45066 45068 45152 45162",
  clermont: "45102 45103 45106 45108 45112 45117 45120 45122 45145 45147 45150 45153 45156 45157 45158 45160 45163 45176",
  brown: "45101 45115 45118 45119 45121 45130 45131 45154 45167 45168 45171",
  clinton: "45107 45113 45114 45138 45146 45148 45159 45164 45166 45169 45177",
  highland: "45110 45123 45132 45133 45135 45142 45155 45172",
  adams: "45105 45144",
  preble: "45070"
};
var ohioZips = Object.fromEntries(
  Object.entries(OHIO_ZIPS).flatMap(([county, zips]) => zips.split(" ").map((z) => ["raw-" + z, { county, state: "OH" }]))
);
var today = (/* @__PURE__ */ new Date()).toISOString().slice(0, 10);
var SEED_TAX_TABLE = {
  ratesStaleAfter: SALES_TAX.ratesYear,
  fallbackRateBp: 780,
  // Hamilton County, the busiest by far
  rates: [...new Set(SALES_TAX.rates.map((r) => r.state + " " + r.county))].map((k) => {
    const [state, county] = k.split(" ");
    return { county, state, rateBp: SALES_TAX.states[state].website ? rateOn(state, county, today) : 0, verifiedYear: SALES_TAX.ratesYear };
  }),
  zipToCounty: {
    // Cincinnati, all of it Hamilton County in the state's table
    "452": { county: "hamilton", state: "OH" },
    // Every 450 and 451 ZIP in the state's table, by its own county. The two
    // prefixes only catch a ZIP the table doesn't list.
    ...ohioZips,
    "450": { county: "butler", state: "OH" },
    "451": { county: "clermont", state: "OH" },
    // Montgomery, OH
    "454": { county: "montgomery", state: "OH" },
    // N. Kentucky
    "410": { county: "kenton", state: "KY" },
    "she-41011": { county: "kenton", state: "KY" },
    "raw-41071": { county: "campbell", state: "KY" },
    "raw-41042": { county: "boone", state: "KY" },
    // SE Indiana
    "470": { county: "dearborn", state: "IN" }
  }
};
function lookupRate(zip, table, currentYear) {
  const clean = (zip || "").trim().slice(0, 5);
  const exact = table.zipToCounty["raw-" + clean];
  const prefix = table.zipToCounty[clean.slice(0, 3)];
  const hit = exact ?? prefix;
  const stale = currentYear > table.ratesStaleAfter;
  if (!hit) {
    return { rateBp: table.fallbackRateBp, county: null, state: null, usedFallback: true, stale };
  }
  const row = table.rates.find((r) => r.county === hit.county && r.state === hit.state);
  if (!row) {
    return { rateBp: table.fallbackRateBp, county: hit.county, state: hit.state, usedFallback: true, stale };
  }
  return { rateBp: row.rateBp, county: row.county, state: row.state, usedFallback: false, stale };
}
function computeTax(taxableBaseCents, zip, table, currentYear) {
  const r = lookupRate(zip, table, currentYear);
  return {
    ...r,
    taxCents: Math.round(taxableBaseCents * r.rateBp / 1e4)
  };
}
var NAMES = { OH: "OH", Ohio: "OH", KY: "KY", Kentucky: "KY", IN: "IN", Indiana: "IN" };
var stateOfZip = (zip) => {
  const n = Number(zip.slice(0, 3));
  return n >= 430 && n <= 459 ? "OH" : n >= 400 && n <= 427 ? "KY" : n >= 460 && n <= 479 ? "IN" : "";
};
function taxPlace(state, county, day) {
  const any = SALES_TAX.rates.find((r) => r.state === state && (!SALES_TAX.states[state].byCounty || r.county === county));
  if (!any) return null;
  return { state, county: SALES_TAX.states[state].byCounty ? county : null, rateBp: rateOn(state, any.county, day), problem: "" };
}
function placeFor(address, day) {
  const none = (problem, state2 = "") => ({ state: state2, county: null, rateBp: 0, problem });
  const text = String(address || "").trim();
  const named = [...text.matchAll(/\b(OH|Ohio|KY|Kentucky|IN|Indiana)\b[\s,.]*(\d{5})\b/g)].at(-1);
  const zip = named?.[2] ?? /\b(\d{5})(?:-\d{4})?(?:,?\s*(?:USA|United States))?$/.exec(text)?.[1];
  if (!zip) return none("no_zip");
  const state = stateOfZip(zip);
  if (!state) return none("outside");
  if (named && NAMES[named[1]] !== state) return none("state_mismatch");
  if (!SALES_TAX.states[state].byCounty) return taxPlace(state, null, day);
  const hit = SEED_TAX_TABLE.zipToCounty["raw-" + zip] ?? (/^45[24]/.test(zip) ? SEED_TAX_TABLE.zipToCounty[zip.slice(0, 3)] : void 0);
  const place = hit && taxPlace(state, hit.county, day);
  if (!place) return none("unknown_zip", state);
  return SALES_TAX.splitZips.includes(zip) ? { ...place, problem: "split_zip" } : place;
}
var taxOn = (cents, rateBp) => Math.round(cents * rateBp / 1e4);

// lib/time/zone.ts
var DAY_MS = 864e5;
var formatters = /* @__PURE__ */ new Map();
function zoneFormat(key, locale, opts) {
  const id = `${key}|${opts.timeZone}`;
  let f = formatters.get(id);
  if (!f) formatters.set(id, f = new Intl.DateTimeFormat(locale, opts));
  return f;
}
function zoneOffsetMs(utcMs, timeZone) {
  const dtf = zoneFormat("offset", "en-US", {
    timeZone,
    hour12: false,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit"
  });
  const parts = dtf.formatToParts(new Date(utcMs));
  const get = (type) => {
    const p = parts.find((x) => x.type === type);
    return p ? Number(p.value) : 0;
  };
  const asIfUtc = Date.UTC(
    get("year"),
    get("month") - 1,
    get("day"),
    get("hour") % 24,
    get("minute"),
    get("second")
  );
  return asIfUtc - utcMs;
}
function zonedToUtc(y, mo, d, h, mi, s, timeZone) {
  const guess = Date.UTC(y, mo - 1, d, h, mi, s);
  const off1 = zoneOffsetMs(guess, timeZone);
  const once = guess - off1;
  const off2 = zoneOffsetMs(once, timeZone);
  const twice = guess - off2;
  if (off1 === off2) return twice;
  const off3 = zoneOffsetMs(twice, timeZone);
  if (off3 === off2) return twice;
  return guess - Math.min(off2, off3);
}
function localParts(ms, timeZone) {
  const dtf = zoneFormat("parts", "en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit"
  });
  const [y, mo, d] = dtf.format(new Date(ms)).split("-").map(Number);
  return { y, mo, d };
}
function localDayStart(ms, timeZone) {
  const { y, mo, d } = localParts(ms, timeZone);
  return zonedToUtc(y, mo, d, 0, 0, 0, timeZone);
}
function localTimeOnDay(dayStartMs, daysAhead, minutesOfDay2, timeZone) {
  const { y, mo, d } = localParts(dayStartMs + daysAhead * DAY_MS + DAY_MS / 2, timeZone);
  return zonedToUtc(y, mo, d, 0, minutesOfDay2, 0, timeZone);
}
function localWeekday(ms, timeZone) {
  const name = zoneFormat("weekday", "en-US", { timeZone, weekday: "short" }).format(new Date(ms));
  return ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].indexOf(name);
}

// lib/pricing/surcharge.ts
function isWeekendStart(slotMs, correction) {
  return !correction && SCHEDULING.weekendDays.includes(localWeekday(slotMs, "America/New_York"));
}
function computeSurcharge(ctx, r) {
  const isEarlyOrLate = !ctx.timeOfDayWaived && (ctx.startMinutesLocal < r.earlyBeforeMinutes || ctx.startMinutesLocal >= r.lateFromMinutes);
  const fromCalendar = typeof ctx.blockFeeBp === "number" && ctx.blockFeeBp >= 0;
  const timeOfDayBp = fromCalendar ? ctx.blockFeeBp : isEarlyOrLate ? r.timeOfDayBp : 0;
  const priorityBp = ctx.priorityBooking ? r.priorityBp : 0;
  const uncapped = timeOfDayBp + priorityBp;
  const cap = Math.max(r.maxTotalBp, timeOfDayBp, priorityBp);
  const appliedBp = Math.min(uncapped, cap);
  return { timeOfDayBp, priorityBp, appliedBp, capped: uncapped > cap };
}
function applySurchargeCents(baseCents, appliedBp) {
  return Math.round(baseCents * appliedBp / 1e4);
}
function surchargeCharge(baseCents, ctx, r) {
  const bd = computeSurcharge(ctx, r);
  const cents = applySurchargeCents(baseCents, bd.appliedBp);
  if (!ctx.weekend || !r.weekendCents || baseCents <= 0) return { cents, weekend: false, bd };
  const withWeekend = applySurchargeCents(baseCents, bd.priorityBp) + r.weekendCents;
  return withWeekend > cents ? { cents: withWeekend, weekend: true, bd } : { cents, weekend: false, bd };
}
function slotNeedsPriority(slotMs, nowMs, r, timeZone = "America/New_York") {
  if (!Number.isFinite(slotMs) || !Number.isFinite(nowMs)) return false;
  const dayIndex2 = (ms) => Math.round(localDayStart(ms, timeZone) / 864e5);
  return dayIndex2(slotMs) < dayIndex2(nowMs) + r.minLeadDays;
}

// lib/pricing/rush.ts
var KINDS = ["interior", "exterior", "both"];
var SOURCE = /^[a-z0-9_-]{1,40}$/;
function isRealDate(v) {
  if (typeof v !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(v)) return false;
  const [y, m, d] = v.split("-").map(Number);
  const t = new Date(Date.UTC(y, m - 1, d));
  return t.getUTCFullYear() === y && t.getUTCMonth() === m - 1 && t.getUTCDate() === d;
}
function checkRushSettings(input) {
  const bad = (where, what) => {
    throw new Error(`config/rush-fee.json: ${where}: ${what}`);
  };
  const days = (v, where) => typeof v === "number" && Number.isInteger(v) && v >= 0 && v <= 30 ? v : bad(where, "rushDays must be a whole number from 0 to 30");
  const list = (v, where) => {
    if (v === void 0) return void 0;
    if (!Array.isArray(v) || !v.length || v.some((s) => typeof s !== "string" || !s.trim())) {
      bad(where, 'must be a list of words, like ["golf"]');
    }
    return v.map((s) => s.trim().toLowerCase());
  };
  if (!input || typeof input !== "object" || Array.isArray(input)) bad("the file", "is not a JSON object");
  const o = input;
  for (const k of Object.keys(o)) {
    if (!["_read_me", "defaultRushDays", "rules"].includes(k)) bad("the file", `unknown key "${k}" (use defaultRushDays, rules)`);
  }
  const defaultRushDays = days(o["defaultRushDays"], "defaultRushDays");
  if (!Array.isArray(o["rules"])) bad("rules", "must be a list (it can be empty: [])");
  const rules = o["rules"].map((r, i) => {
    if (!r || typeof r !== "object" || Array.isArray(r)) bad(`rule ${i + 1}`, "must be an object");
    const rr = r;
    const name = typeof rr["name"] === "string" && rr["name"].trim() ? rr["name"].trim() : `rule ${i + 1}`;
    for (const k of Object.keys(rr)) {
      if (!["name", "when", "rushDays", "note"].includes(k)) bad(name, `unknown key "${k}" (use name, when, rushDays, note)`);
    }
    const w = rr["when"];
    if (!w || typeof w !== "object" || Array.isArray(w)) bad(name, "needs a 'when' object with at least one condition");
    if (!Object.keys(w).length) bad(name, "'when' has no conditions; for every booking, change defaultRushDays instead");
    const known = ["sources", "kinds", "packages", "from", "until"];
    for (const k of Object.keys(w)) if (!known.includes(k)) bad(name, `unknown condition "${k}" (use ${known.join(", ")})`);
    const when = {};
    const sources = list(w["sources"], `${name}, sources`);
    if (sources) {
      for (const src of sources) if (!SOURCE.test(src)) bad(name, `source "${src}": lower case letters, digits, - and _ only, at most 40`);
      when.sources = sources;
    }
    const kinds = list(w["kinds"], `${name}, kinds`);
    if (kinds) {
      for (const k of kinds) if (!KINDS.includes(k)) bad(name, `kind "${k}" is not one of ${KINDS.join(", ")}`);
      when.kinds = kinds;
    }
    const packages = list(w["packages"], `${name}, packages`);
    if (packages) {
      for (const p of packages) if (!findPackage(p)) bad(name, `no package called "${p}"`);
      when.packages = packages;
    }
    for (const k of ["from", "until"]) {
      if (w[k] === void 0) continue;
      if (!isRealDate(w[k])) bad(name, `${k} must be a real date like 2027-06-30`);
      when[k] = w[k];
    }
    if (when.from && when.until && when.from > when.until) bad(name, "from is after until");
    return { name, when, rushDays: days(rr["rushDays"], `${name}, rushDays`) };
  });
  return { defaultRushDays, rules };
}
var RUSH_SETTINGS = checkRushSettings(rush_fee_default);
function sourceKey(source) {
  return String(source ?? "").split("/")[0].trim().toLowerCase().replace(/[^a-z0-9_-]/g, "").slice(0, 40);
}
function bookingSide(packageIds = []) {
  let inside = false;
  let outside = false;
  for (const id of packageIds) {
    const c2 = findPackage(id)?.category;
    if (c2 === "interior") inside = true;
    if (c2 === "exterior") outside = true;
  }
  return inside && outside ? "both" : inside ? "interior" : outside ? "exterior" : null;
}
function rushRuleFor(b, nowMs, s = RUSH_SETTINGS, timeZone = "America/New_York") {
  const { y, mo, d } = localParts(nowMs, timeZone);
  const today2 = `${y}-${String(mo).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
  const src = sourceKey(b.source);
  const ids = b.packageIds ?? [];
  const side = bookingSide(ids);
  return s.rules.find(
    ({ when: w }) => (!w.sources || !!src && w.sources.includes(src)) && (!w.kinds || !!side && w.kinds.includes(side)) && (!w.packages || ids.some((id) => w.packages.includes(id))) && (!w.from || today2 >= w.from) && (!w.until || today2 <= w.until)
  ) ?? null;
}
function rushWindow(b, nowMs, s = RUSH_SETTINGS, timeZone = "America/New_York") {
  if (b.offer) return { minLeadDays: 0 };
  const rule = rushRuleFor(b, nowMs, s, timeZone);
  return { minLeadDays: rule ? rule.rushDays : s.defaultRushDays };
}

// lib/availability/slots.ts
var ZONE = "America/New_York";
var DEFAULT_BOOKING_WINDOW = {
  earliestStartMin: 6 * 60,
  // 10pm. Which does NOT mean any job can start at 10pm: serviceEndByMin
  // still has to be met, so a 10pm start is only ever available to a job of
  // two hours or less. The rule falls out of the arithmetic rather than
  // needing a clause of its own.
  latestStartMin: 22 * 60,
  serviceEndByMin: 24 * 60,
  // Washing a car you cannot see is how panels get missed and paint gets
  // marred. Exterior work has a harder cut-off than interior work.
  latestExteriorStartMin: 20 * 60
};
var IGNORE_RETURN_AFTER_MIN = 18 * 60;
var IGNORE_OUTBOUND_BEFORE_MIN = 10 * 60;
var TRAVEL_FITS_IN_HOUR_MIN = 45;
function travelBufferMin(oneWayMinutes) {
  const drive = Number.isFinite(oneWayMinutes) ? Math.max(0, oneWayMinutes) : 0;
  return drive <= TRAVEL_FITS_IN_HOUR_MIN ? 60 : drive + 15;
}
var MIN = 6e4;
function mergeIntervals(list) {
  if (list.length === 0) return [];
  const sorted = [...list].sort((a, b) => a.start - b.start);
  const out = [{ ...sorted[0] }];
  for (let i = 1; i < sorted.length; i++) {
    const cur = sorted[i];
    const last = out[out.length - 1];
    if (cur.start <= last.end) last.end = Math.max(last.end, cur.end);
    else out.push({ ...cur });
  }
  return out;
}
function subtractIntervals(open, busy) {
  const merged = mergeIntervals(busy);
  let free = mergeIntervals(open);
  for (const b of merged) {
    const next = [];
    for (const f of free) {
      if (b.end <= f.start || b.start >= f.end) {
        next.push(f);
        continue;
      }
      if (b.start > f.start) next.push({ start: f.start, end: b.start });
      if (b.end < f.end) next.push({ start: b.end, end: f.end });
    }
    free = next;
  }
  return free;
}
function computeSlots(req) {
  const commitmentMs = (req.travelBeforeMin + req.serviceDurationMin + req.travelAfterMin) * MIN;
  if (commitmentMs <= 0) return [];
  const free = subtractIntervals(req.openBlocks, req.busy);
  const stretches = mergeIntervals(req.openBlocks);
  const dayOpens = new Set(stretches.map((b) => b.start));
  const dayCloses = new Set(stretches.map((b) => b.end));
  const step = Math.max(1, req.granularityMin) * MIN;
  const out = [];
  const wanted = req.preferredStartsMin;
  const win = req.bookingWindow ?? DEFAULT_BOOKING_WINDOW;
  for (const f of free) {
    const outboundFree = (start) => req.ignoreOutboundBeforeMin !== void 0 && // This free interval has to BEGIN where availability begins. A gap that
    // opens at 9am because a job finished is not the start of the day, and
    // the drive to the next customer genuinely does have to fit in it:
    // without this check, two jobs could be booked back to back with no
    // time to drive between them.
    dayOpens.has(f.start) && // Not straight after other work: a separate OPEN block or a job that
    // ends less than a drive before this stretch opens (review, November
    // 14) means the detailer is driving from there, inside the day.
    !stretches.some((b) => b.end < f.start && b.end > f.start - req.travelBeforeMin * MIN) && !req.busy.some((b) => b.end <= f.start && b.end > f.start - req.travelBeforeMin * MIN) && // And only for a start the drive could not have fitted in front of.
    // 7am with an hour's drive fits inside a 6am opening on its own.
    start - f.start < req.travelBeforeMin * MIN;
    const slack = Math.max(0, req.arrivalWindowMin ?? 0) * MIN;
    const earliest = outboundFree(ceilTo(Math.max(f.start, req.notBefore), step)) ? Math.max(f.start, req.notBefore) : Math.max(f.start + req.travelBeforeMin * MIN - slack, f.start, req.notBefore);
    let t = ceilTo(earliest, step);
    while (true) {
      const arrival = outboundFree(t) ? t : Math.max(t, f.start + req.travelBeforeMin * MIN);
      const late = arrival - t;
      const returnMin = req.ignoreReturnAfterMin !== void 0 && dayCloses.has(f.end) && localMinutesOfDay(t, req.timeZone) >= req.ignoreReturnAfterMin ? 0 : req.travelAfterMin;
      const commitmentEnd = arrival + (req.serviceDurationMin + returnMin) * MIN;
      if (arrival + req.serviceDurationMin * MIN > f.end) break;
      if (commitmentEnd > f.end) {
        t += step;
        continue;
      }
      if (t > req.notAfter) break;
      if (late <= slack && (!req.allowedWeekdays || req.allowedWeekdays.includes(localWeekday(t, req.timeZone ?? ZONE))) && withinBookingWindow(t, req.serviceDurationMin + late / MIN, win, req.timeZone, req.hasExterior) && matchesPreferred(t, wanted, req.timeZone)) {
        out.push(t);
        if (req.lateBy && late > 0) req.lateBy.set(t, late / MIN);
      }
      t += step;
    }
  }
  return out.sort((a, b) => a - b);
}
function ceilTo(ms, step) {
  return Math.ceil(ms / step) * step;
}
var ARRIVAL_WINDOW_MIN = SCHEDULING.arrivalWindowMinutes;
var TIME_BANDS = [
  {
    id: "early",
    label: "Early Morning",
    fromMin: 6 * 60,
    toMin: 10 * 60,
    premium: true,
    preferMin: 8 * 60,
    range: "6am to 10am"
  },
  {
    id: "midday",
    label: "Midday",
    fromMin: 10 * 60,
    toMin: 14 * 60,
    premium: false,
    preferMin: 10 * 60,
    range: "10am to 2pm"
  },
  {
    id: "afternoon",
    label: "Afternoon",
    fromMin: 14 * 60,
    toMin: 18 * 60,
    premium: false,
    preferMin: 16 * 60,
    range: "2pm to 6pm"
  },
  {
    id: "evening",
    label: "Late Evening",
    fromMin: 18 * 60,
    // Exclusive, and a 10pm start is allowed, so this is a minute past it.
    toMin: 22 * 60 + 1,
    premium: true,
    // Earliest in the band rather than a fixed hour: a late job should be as
    // early as it can be, not as late as it is allowed to be.
    preferMin: 18 * 60,
    range: "6pm to 10pm"
  }
];
function withinBookingWindow(ms, serviceDurationMin, win, timeZone, hasExterior) {
  const startMin = localMinutesOfDay(ms, timeZone);
  if (startMin < win.earliestStartMin || startMin > win.latestStartMin) return false;
  if (hasExterior && win.latestExteriorStartMin !== void 0 && startMin > win.latestExteriorStartMin) {
    return false;
  }
  return startMin + serviceDurationMin <= win.serviceEndByMin;
}
function matchesPreferred(ms, wanted, timeZone) {
  if (!wanted) return true;
  const mins = localMinutesOfDay(ms, timeZone);
  const day = localWeekday(ms, timeZone ?? ZONE);
  const list = day === 0 || day === 6 ? wanted.weekend : wanted.weekday;
  return list.includes(mins);
}
function localMinutesOfDay(ms, timeZone = "America/New_York") {
  const parts = zoneFormat("minutes", "en-US", {
    timeZone,
    hour: "2-digit",
    minute: "2-digit",
    hour12: false
  }).formatToParts(new Date(ms));
  const h = Number(parts.find((p) => p.type === "hour")?.value ?? "0");
  const m = Number(parts.find((p) => p.type === "minute")?.value ?? "0");
  return h % 24 * 60 + m;
}
var DAY_ANCHORS_MIN = {
  weekday: [10 * 60, 16 * 60],
  // Three on a weekend, because those are the days worth filling hardest.
  // All inside standard hours: recommending 8am would be steering somebody
  // into a 20% early-start premium they never asked for, which is the one
  // thing a recommendation must never do.
  weekend: [10 * 60, 13 * 60, 16 * 60]
};

// lib/travel/zipRanges.ts
var MAX_ONE_WAY_MINUTES = 12 * 60;
var ZIP_RANGES = [
  // Cincinnati core
  { zip: "45220", area: "Clifton", minMin: 2, maxMin: 8 },
  { zip: "45219", area: "Corryville, UC", minMin: 3, maxMin: 9 },
  { zip: "45216", area: "Elmwood Place", minMin: 6, maxMin: 12 },
  { zip: "45217", area: "St Bernard", minMin: 6, maxMin: 12 },
  { zip: "45223", area: "Northside", minMin: 5, maxMin: 11 },
  { zip: "45225", area: "Camp Washington", minMin: 5, maxMin: 11 },
  { zip: "45232", area: "Winton Place", minMin: 7, maxMin: 13 },
  { zip: "45229", area: "Avondale", minMin: 5, maxMin: 11 },
  { zip: "45206", area: "Walnut Hills", minMin: 7, maxMin: 13 },
  { zip: "45207", area: "Evanston", minMin: 8, maxMin: 14 },
  { zip: "45212", area: "Norwood", minMin: 8, maxMin: 15 },
  { zip: "45202", area: "Downtown, OTR", minMin: 9, maxMin: 16 },
  { zip: "45214", area: "West End", minMin: 8, maxMin: 15 },
  { zip: "45224", area: "College Hill", minMin: 9, maxMin: 16 },
  { zip: "45237", area: "Bond Hill, Roselawn", minMin: 9, maxMin: 16 },
  { zip: "45208", area: "Hyde Park", minMin: 11, maxMin: 18 },
  { zip: "45209", area: "Oakley", minMin: 10, maxMin: 17 },
  { zip: "45213", area: "Pleasant Ridge", minMin: 12, maxMin: 18 },
  { zip: "45226", area: "Mount Lookout", minMin: 13, maxMin: 20 },
  { zip: "45227", area: "Madeira, Mariemont", minMin: 15, maxMin: 23 },
  { zip: "45215", area: "Reading, Wyoming", minMin: 12, maxMin: 19 },
  { zip: "45211", area: "Westwood", minMin: 12, maxMin: 20 },
  { zip: "45238", area: "Delhi, Price Hill", minMin: 14, maxMin: 23 },
  { zip: "45239", area: "Monfort Heights", minMin: 13, maxMin: 21 },
  { zip: "45231", area: "Mount Healthy", minMin: 13, maxMin: 21 },
  { zip: "45230", area: "Anderson", minMin: 17, maxMin: 26 },
  { zip: "45233", area: "Sayler Park", minMin: 18, maxMin: 27 },
  { zip: "45236", area: "Kenwood, Deer Park", minMin: 14, maxMin: 21 },
  { zip: "45243", area: "Indian Hill", minMin: 17, maxMin: 25 },
  { zip: "45244", area: "Newtown", minMin: 18, maxMin: 27 },
  { zip: "45245", area: "Batavia", minMin: 25, maxMin: 35 },
  { zip: "45255", area: "Cherry Grove", minMin: 20, maxMin: 29 },
  { zip: "45240", area: "Forest Park", minMin: 16, maxMin: 24 },
  { zip: "45246", area: "Springdale", minMin: 16, maxMin: 24 },
  { zip: "45241", area: "Sharonville", minMin: 17, maxMin: 26 },
  { zip: "45242", area: "Blue Ash", minMin: 17, maxMin: 26 },
  { zip: "45249", area: "Symmes", minMin: 21, maxMin: 30 },
  { zip: "45247", area: "Bridgetown", minMin: 16, maxMin: 25 },
  { zip: "45248", area: "Dent", minMin: 17, maxMin: 26 },
  { zip: "45251", area: "Colerain", minMin: 15, maxMin: 24 },
  { zip: "45252", area: "Groesbeck", minMin: 16, maxMin: 25 },
  { zip: "45150", area: "Milford", minMin: 22, maxMin: 32 },
  { zip: "45140", area: "Loveland", minMin: 24, maxMin: 34 },
  { zip: "45069", area: "West Chester", minMin: 25, maxMin: 35 },
  { zip: "45011", area: "Hamilton", minMin: 28, maxMin: 40 },
  { zip: "45013", area: "Hamilton west", minMin: 30, maxMin: 42 },
  { zip: "45014", area: "Fairfield", minMin: 24, maxMin: 34 },
  { zip: "45015", area: "Fairfield north", minMin: 26, maxMin: 36 },
  { zip: "45040", area: "Mason", minMin: 28, maxMin: 39 },
  { zip: "45036", area: "Lebanon", minMin: 34, maxMin: 46 },
  { zip: "45066", area: "Springboro", minMin: 38, maxMin: 50 },
  { zip: "45044", area: "Middletown", minMin: 40, maxMin: 52 },
  { zip: "45005", area: "Franklin", minMin: 40, maxMin: 52 },
  { zip: "45056", area: "Oxford", minMin: 42, maxMin: 55 },
  { zip: "45030", area: "Harrison", minMin: 26, maxMin: 36 },
  { zip: "45103", area: "Batavia east", minMin: 28, maxMin: 38 },
  // Northern Kentucky
  { zip: "41011", area: "Covington", minMin: 12, maxMin: 20 },
  { zip: "41014", area: "Covington south", minMin: 14, maxMin: 22 },
  { zip: "41016", area: "Covington west", minMin: 14, maxMin: 22 },
  { zip: "41017", area: "Fort Mitchell", minMin: 17, maxMin: 26 },
  { zip: "41071", area: "Newport", minMin: 13, maxMin: 21 },
  { zip: "41073", area: "Bellevue", minMin: 15, maxMin: 23 },
  { zip: "41075", area: "Fort Thomas", minMin: 17, maxMin: 25 },
  { zip: "41076", area: "Cold Spring", minMin: 20, maxMin: 29 },
  { zip: "41018", area: "Erlanger", minMin: 20, maxMin: 29 },
  { zip: "41042", area: "Florence", minMin: 23, maxMin: 33 },
  { zip: "41048", area: "Hebron", minMin: 25, maxMin: 35 },
  { zip: "41005", area: "Burlington", minMin: 26, maxMin: 36 },
  { zip: "41051", area: "Independence", minMin: 25, maxMin: 35 },
  { zip: "41091", area: "Union", minMin: 28, maxMin: 38 },
  { zip: "41001", area: "Alexandria", minMin: 25, maxMin: 35 },
  { zip: "41094", area: "Walton", minMin: 30, maxMin: 41 },
  // Southeast Indiana
  { zip: "47025", area: "Lawrenceburg", minMin: 27, maxMin: 37 },
  { zip: "47001", area: "Aurora", minMin: 31, maxMin: 42 },
  { zip: "47060", area: "West Harrison", minMin: 26, maxMin: 36 },
  { zip: "47012", area: "Brookville", minMin: 40, maxMin: 52 },
  { zip: "47006", area: "Batesville", minMin: 45, maxMin: 58 }
];
var PREFIX_FALLBACK = {
  "452": { area: "Cincinnati", minMin: 8, maxMin: 22 },
  "451": { area: "Greater Cincinnati", minMin: 15, maxMin: 35 },
  "450": { area: "Butler County", minMin: 24, maxMin: 42 },
  "454": { area: "Dayton area", minMin: 45, maxMin: 65 },
  "410": { area: "Northern Kentucky", minMin: 14, maxMin: 36 },
  "470": { area: "Southeast Indiana", minMin: 27, maxMin: 52 }
};
function estimateOneWayMinutes(zip) {
  const hit = lookupZip(zip);
  if (!hit) return null;
  return Math.round((hit.minMin + hit.maxMin) / 2);
}
function lookupZip(zip) {
  const clean = (zip || "").trim().slice(0, 5);
  if (!/^\d{5}$/.test(clean)) return null;
  const exact = ZIP_RANGES.find((z) => z.zip === clean);
  if (exact) return { found: true, area: exact.area, minMin: exact.minMin, maxMin: exact.maxMin };
  const pre = PREFIX_FALLBACK[clean.slice(0, 3)];
  if (pre) return { found: false, ...pre };
  return null;
}

// ../config/promo-codes.json
var promo_codes_default = {
  _read_me: [
    "Discount codes customers can type at checkout. The browser and the payment and confirmation functions all read this file, and the server re-checks every code itself, so editing a request can't invent a discount.",
    "Each code: code (letters and digits, matched however it's typed), label (shown on the price breakdown), percentOff OR dollarsOff, active (true or false), blurb (one short line shown when the code lands).",
    "Optional: until (YYYY-MM-DD, Cincinnati time; the code works all of that day, then stops). Leave it out and the code NEVER ends on its own, which is the safe choice for anything printed. minServiceDollars (refuse it under this much service). note (for us; never shown).",
    "To switch a code off at once: active false. To add one: copy a block. A mistake in this file fails the build instead of reaching customers.",
    "One code per booking. 'One per customer' is NOT checked yet: a customer can use the same code on a second booking."
  ],
  codes: [
    {
      code: "LIKENEW",
      label: "LIKENEW, 10% off",
      percentOff: 10,
      active: true,
      blurb: "10% off your service."
    },
    {
      code: "FRIANDFAM",
      label: "FRIANDFAM, 25% off",
      percentOff: 25,
      active: true,
      blurb: "Friends and family rate, 25% off your service.",
      note: "Not advertised anywhere. Elijah hands it to friends, family and anyone working for him. If it leaks, set active to false and it stops on the next deploy."
    },
    {
      code: "GOLF10",
      label: "GOLF10, 10% off",
      percentOff: 10,
      active: false,
      blurb: "10% off your service.",
      note: "For the golf booklet (owner, November 11, 2026). Off until the owner decides to show it; the plan is an A/B test of showing it or not (config/experiments.json). Owner wants one per customer, which isn't enforced yet."
    },
    {
      code: "PRESTIGE10",
      label: "PRESTIGE10, 10% off",
      percentOff: 10,
      active: false,
      blurb: "10% off your service.",
      note: "For Prestige Living (owner, November 11, 2026). Off until the owner decides; same as GOLF10."
    }
  ]
};

// lib/pricing/promos.ts
function checkPromoCodes(input) {
  const bad = (where, what) => {
    throw new Error(`config/promo-codes.json: ${where}: ${what}`);
  };
  if (!input || typeof input !== "object" || Array.isArray(input)) bad("the file", "is not a JSON object");
  for (const k of Object.keys(input)) if (!["_read_me", "codes"].includes(k)) bad("the file", `unknown key "${k}" (use codes)`);
  const codes = input.codes;
  if (!Array.isArray(codes)) bad("codes", "must be a list");
  const seen = /* @__PURE__ */ new Set();
  const known = ["code", "label", "percentOff", "dollarsOff", "active", "until", "minServiceDollars", "blurb", "note"];
  return codes.map((c2, i) => {
    const o = c2 ?? {};
    const code = typeof o["code"] === "string" ? normalisePromo(o["code"]) : "";
    const where = code || `code ${i + 1}`;
    if (!/^[A-Z0-9]{3,32}$/.test(code)) bad(where, "code must be 3 to 32 letters or digits");
    if (seen.has(code)) bad(where, "this code is listed twice");
    seen.add(code);
    for (const k of Object.keys(o)) if (!known.includes(k)) bad(where, `unknown field "${k}" (use ${known.join(", ")})`);
    if (typeof o["label"] !== "string" || !o["label"].trim()) bad(where, "needs a label");
    if (typeof o["active"] !== "boolean") bad(where, "active must be true or false");
    const pct = o["percentOff"];
    const usd = o["dollarsOff"];
    if (pct === void 0 === (usd === void 0)) bad(where, "give percentOff OR dollarsOff, not both or neither");
    if (pct !== void 0 && (typeof pct !== "number" || !(pct > 0 && pct <= 100))) bad(where, "percentOff must be more than 0 and at most 100");
    if (usd !== void 0 && (typeof usd !== "number" || !(usd > 0))) bad(where, "dollarsOff must be more than 0");
    const until = o["until"];
    if (until !== void 0 && !isRealDate(until)) bad(where, "until must be a real date like 2027-06-30");
    for (const k of ["label", "blurb"]) {
      const words = typeof o[k] === "string" ? o[k] : "";
      for (const m of words.matchAll(/(\d+(?:\.\d+)?)\s*%\s*off/gi)) if (Number(m[1]) !== pct) bad(where, `${k} says ${m[0]} but percentOff is ${pct ?? "not set"}`);
      for (const m of words.matchAll(/\$\s*(\d+(?:\.\d+)?)\s*off/gi)) if (Number(m[1]) !== usd) bad(where, `${k} says ${m[0]} but dollarsOff is ${usd ?? "not set"}`);
    }
    const min = o["minServiceDollars"];
    if (min !== void 0 && (typeof min !== "number" || min < 0)) bad(where, "minServiceDollars must be 0 or more");
    return {
      code,
      label: o["label"].trim(),
      ...pct !== void 0 ? { percentBp: Math.round(pct * 100) } : {},
      ...usd !== void 0 ? { amountCents: Math.round(usd * 100) } : {},
      active: o["active"],
      ...until !== void 0 ? { expiresOn: until } : {},
      ...min !== void 0 ? { minServiceCents: Math.round(min * 100) } : {},
      ...typeof o["blurb"] === "string" ? { blurb: o["blurb"] } : {}
    };
  });
}
var PROMOS = checkPromoCodes(promo_codes_default);
function normalisePromo(code) {
  return String(code ?? "").trim().toUpperCase().replace(/\s+/g, "");
}
function findPromo(code, opts = {}) {
  const wanted = normalisePromo(code);
  if (!wanted) return { promo: null, rejected: "empty" };
  const hit = PROMOS.find((p) => normalisePromo(p.code) === wanted);
  if (!hit || !hit.active) return { promo: null, rejected: "unknown" };
  if (hit.expiresOn) {
    const today2 = opts.today ?? /* @__PURE__ */ new Date();
    const { y, mo, d } = localParts(today2.getTime(), "America/New_York");
    const stamp = `${y}-${String(mo).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
    if (stamp > hit.expiresOn) return { promo: null, rejected: "expired" };
  }
  if (hit.minServiceCents !== void 0 && opts.serviceCents !== void 0 && opts.serviceCents < hit.minServiceCents) {
    return { promo: null, rejected: "too_small" };
  }
  return { promo: hit, rejected: null };
}
function promoDiscountCents(promo, serviceCents) {
  if (!promo || serviceCents <= 0) return 0;
  const raw = promo.percentBp ? Math.round(serviceCents * promo.percentBp / 1e4) : promo.amountCents ?? 0;
  return Math.max(0, Math.min(raw, serviceCents));
}

// lib/pricing/mileage.ts
function mileageFeeCents(oneWayMinutes, r) {
  if (!Number.isFinite(oneWayMinutes) || oneWayMinutes <= r.freeMinutes) return 0;
  const t = oneWayMinutes;
  const raw = t <= r.tier2StartMin ? (t - r.freeMinutes) * r.tier1RateCents : r.tier2BaseCents + (t - r.tier2StartMin) * r.tier2RateCents;
  const step = r.roundToCents;
  if (t < r.roundDownBelowMin) return Math.floor(raw / step) * step;
  if (t < r.roundNearestBelowMin) return Math.round(raw / step) * step;
  return Math.ceil(raw / step) * step;
}

// lib/pricing/quote.ts
function weekendLabel(priorityBp) {
  return priorityBp > 0 ? "Rush (" + priorityBp / 100 + "%) and weekend fee" : "Weekend fee, Friday to Sunday";
}
function surchargeLabel(bd, startMinutesLocal) {
  const pct = " (" + bd.appliedBp / 100 + "%)";
  const hour = startMinutesLocal !== void 0 && startMinutesLocal < 12 * 60 ? "early start" : "late start";
  if (bd.priorityBp > 0 && bd.timeOfDayBp > 0) return "Rush and " + hour + " fee" + pct;
  if (bd.priorityBp > 0) return "Rush fee" + pct;
  return hour.charAt(0).toUpperCase() + hour.slice(1) + " fee" + pct;
}
function quote(cart, r, taxTable = SEED_TAX_TABLE, year = (/* @__PURE__ */ new Date()).getFullYear()) {
  const lines = [];
  cart.vehicles.forEach((vehicle, vi) => {
    const vLines = [];
    for (const pkg of vehicle.packages) {
      const offer = vi === 0 && cart.offer?.packageId === pkg.id ? cart.offer : null;
      vLines.push({
        kind: "package",
        label: offer?.name ?? pkg.name,
        vehicleIndex: vi,
        amountCents: pkg.priceCents,
        durationMin: pkg.durationMin + (offer?.extraMin ?? 0)
      });
      if (offer && offer.priceCents < pkg.priceCents) {
        vLines.push({
          kind: "offer_discount",
          label: "Offer price",
          vehicleIndex: vi,
          amountCents: offer.priceCents - pkg.priceCents,
          durationMin: 0
        });
      }
    }
    for (const a of vehicle.addons) {
      vLines.push({
        kind: "addon",
        label: a.tierLabel && a.tierLabel !== a.name ? a.name + ": " + a.tierLabel : a.name,
        vehicleIndex: vi,
        amountCents: a.priceCents,
        durationMin: a.durationMin
      });
    }
    if (vehicle.correction) {
      const c2 = vehicle.correction;
      vLines.push({
        kind: "correction",
        label: c2.tierLabel,
        vehicleIndex: vi,
        amountCents: c2.addCents,
        durationMin: c2.addMin
      });
      if (c2.coatingAddCents > 0) {
        vLines.push({
          kind: "coating",
          label: c2.coatingLabel + " coating",
          vehicleIndex: vi,
          amountCents: c2.coatingAddCents,
          durationMin: 0
        });
      }
      if (c2.canopyCents && c2.canopyCents > 0) {
        vLines.push({
          kind: "canopy",
          label: "Canopy setup, no garage",
          vehicleIndex: vi,
          amountCents: c2.canopyCents,
          durationMin: 30
        });
      }
    }
    const anyWork = vLines.length > 0;
    if (anyWork && vehicle.sizeUpchargeCents && vehicle.sizeUpchargeCents > 0) {
      vLines.push({
        kind: "size_upcharge",
        // An ad page asks only about a third row, and its offer already holds the time.
        label: cart.offer ? "Third row" : "Size, " + (vehicle.sizeLabel ?? "vehicle").toLowerCase() + " vehicle",
        vehicleIndex: vi,
        amountCents: vehicle.sizeUpchargeCents,
        durationMin: cart.offer ? 0 : vehicle.sizeExtraMin ?? 0
      });
    }
    const hasInt = vehicle.packages.some((p) => p.category === "interior");
    const hasExt = vehicle.packages.some((p) => p.category === "exterior");
    if (hasInt && hasExt) {
      vLines.push({
        kind: "combo_discount",
        label: "Interior + exterior discount",
        vehicleIndex: vi,
        amountCents: -r.comboDiscountCents,
        durationMin: 0
      });
    }
    lines.push(...vLines);
  });
  const serviceListCents = lines.reduce((s, l) => s + l.amountCents, 0);
  const listOf = (vi) => lines.reduce((s, l) => l.vehicleIndex === vi ? s + l.amountCents : s, 0);
  const vehicleList = cart.vehicles.map((_, vi) => listOf(vi));
  const percentOf = (cents, bp) => Math.max(0, Math.round(cents * bp / 1e4));
  const promoLookup = cart.promoCode && !cart.offer ? findPromo(cart.promoCode, { serviceCents: serviceListCents }) : { promo: null, rejected: null };
  const discount = (kind, label, cents) => {
    if (cents > 0) lines.push({ kind, label, vehicleIndex: null, amountCents: -cents, durationMin: 0 });
    return cents;
  };
  const promoBp = promoLookup.promo?.percentBp ?? 0;
  const extraBp = (cart.visits ?? 1) > 1 ? r.additionalVehicleSeparateVisitBp : r.additionalVehicleDiscountBp;
  const codeOnExtras = promoBp > extraBp;
  let multiVehicleDiscountCents = 0;
  if (!codeOnExtras) {
    vehicleList.forEach((cents, vi) => {
      if (vi > 0) {
        multiVehicleDiscountCents += discount(
          "additional_vehicle_discount",
          "Vehicle " + (vi + 1) + ", " + extraBp / 100 + "% off",
          percentOf(cents, extraBp)
        );
      }
    });
  }
  let promoDiscountCents2 = 0;
  if (promoLookup.promo) {
    const firstOnly = vehicleList.length > 1 && !codeOnExtras;
    const worth = promoBp > 0 ? (codeOnExtras ? vehicleList : vehicleList.slice(0, 1)).reduce((s, cents) => s + percentOf(cents, promoBp), 0) : promoDiscountCents(promoLookup.promo, vehicleList[0] ?? 0);
    promoDiscountCents2 = discount("promo_discount", promoLookup.promo.label + (firstOnly ? " (vehicle 1)" : ""), worth);
  }
  const payInFullSavingsCents = serviceListCents > 0 ? Math.round(serviceListCents * r.payInFullDiscountBp / 1e4) : 0;
  const payInFullDiscountCents = cart.payInFull ? discount("pay_in_full_discount", "Paid in full, " + r.payInFullDiscountBp / 100 + "% off", payInFullSavingsCents) : 0;
  const serviceSubtotalCents = lines.reduce((s, l) => s + l.amountCents, 0);
  const serviceDurationMin = lines.reduce((s, l) => s + l.durationMin, 0);
  const vehicleMinutes = cart.vehicles.map((_, vi) => lines.reduce((s, l) => l.vehicleIndex === vi ? s + l.durationMin : s, 0));
  const vehicleNetCents = vehicleList.map((cents) => cents - percentOf(cents, Math.max(extraBp, promoBp)));
  if (vehicleNetCents.length) vehicleNetCents[0] = serviceSubtotalCents - vehicleNetCents.slice(1).reduce((s, c2) => s + c2, 0);
  const later = cart.laterContexts;
  const visitFee = (cents, ctx, tag) => {
    if (!ctx) return { cents: 0, weekend: false, bd: { timeOfDayBp: 0, priorityBp: 0, appliedBp: 0, capped: false } };
    const f = surchargeCharge(cents, ctx, r.surcharge);
    if (f.cents > 0) {
      lines.push({
        kind: "surcharge",
        label: (f.weekend ? weekendLabel(f.bd.priorityBp) : surchargeLabel(f.bd, ctx.startMinutesLocal)) + tag,
        vehicleIndex: null,
        amountCents: f.cents,
        durationMin: 0
      });
    }
    return f;
  };
  const fee = visitFee(later ? vehicleNetCents[0] ?? 0 : serviceSubtotalCents, cart.surchargeContext, later ? " (vehicle 1)" : "");
  const bd = fee.bd;
  const surchargeCents = (later ?? []).reduce(
    (s, ctx, i) => s + visitFee(vehicleNetCents[i + 1] ?? 0, ctx, " (vehicle " + (i + 2) + ")").cents,
    fee.cents
  );
  const travelIsEstimate = cart.oneWayMinutes === null;
  const visits = Math.max(1, cart.visits ?? 1);
  const perVisit = travelIsEstimate ? 0 : mileageFeeCents(cart.oneWayMinutes, r.mileage);
  const travelCents = perVisit * visits;
  if (travelCents > 0) {
    lines.push({
      kind: "travel",
      label: visits > 1 ? "Travel, " + visits + " separate visits" : "Travel",
      vehicleIndex: null,
      amountCents: travelCents,
      durationMin: 0
    });
  }
  const taxableBase = serviceSubtotalCents + surchargeCents + travelCents;
  const taxIsEstimate = !cart.zip;
  const t = taxIsEstimate ? { taxCents: 0, rateBp: 0, county: null } : computeTax(taxableBase, cart.zip, taxTable, year);
  if (t.taxCents > 0) {
    lines.push({
      kind: "tax",
      label: "Sales tax, " + (t.rateBp / 100).toFixed(2) + "%",
      vehicleIndex: null,
      amountCents: t.taxCents,
      durationMin: 0
    });
  }
  const totalCents = taxableBase + t.taxCents;
  const grossBeforeMultiCents = multiVehicleDiscountCents > 0 ? quote(cart, { ...r, additionalVehicleDiscountBp: 0, additionalVehicleSeparateVisitBp: 0 }, taxTable, year).totalCents : totalCents;
  const depositCents = Math.round(totalCents * r.depositBp / 1e4);
  return {
    promoCode: promoLookup.promo ? promoLookup.promo.code : null,
    promoDiscountCents: promoDiscountCents2,
    promoRejected: promoLookup.rejected,
    lines,
    serviceSubtotalCents,
    vehicleNetCents,
    vehicleMinutes,
    surchargeCents,
    surchargeBp: fee.weekend ? bd.priorityBp : bd.appliedBp,
    surchargeCapped: bd.capped,
    travelCents,
    travelIsEstimate,
    taxCents: t.taxCents,
    taxRateBp: t.rateBp,
    taxIsEstimate,
    taxCounty: t.county,
    totalCents,
    depositCents,
    balanceCents: totalCents - depositCents,
    payInFullDiscountCents,
    payInFullSavingsCents,
    payAfterEligible: totalCents <= r.payAfterMaxCents,
    serviceDurationMin,
    grossBeforeMultiCents,
    multiVehicleDiscountCents
  };
}

// lib/catalog/icons.ts
var ADDON_ICONS = {
  /** Paw print. */
  paw: '<circle cx="6.8" cy="9.5" r="1.9"/><circle cx="11.4" cy="6.8" r="1.9"/><circle cx="16.6" cy="9" r="1.9"/><path d="M7.2 16.6c0-2.5 2.2-4.3 4.7-4.3s4.7 1.8 4.7 4.3c0 2-1.6 3.4-3.4 3.4-.9 0-1.1-.4-1.3-.4s-.4.4-1.3.4c-1.8 0-3.4-1.4-3.4-3.4z"/>',
  /** A droplet on a surface: a stain being lifted. */
  droplet: '<path d="M12 3.4c3 3.7 4.6 6.3 4.6 8.4a4.6 4.6 0 1 1-9.2 0c0-2.1 1.6-4.7 4.6-8.4z"/><path d="M4 20.5h16"/>',
  /** Vapour rising off a surface. */
  steam: '<path d="M4 20.5h16"/><path d="M8 17c0-2 2-2.6 2-4.6S8 9.4 8 7.4"/><path d="M12 17c0-2 2-2.6 2-4.6S12 9.4 12 7.4"/><path d="M16 17c0-2 2-2.6 2-4.6"/>',
  /** Three bonded atoms: O3. */
  molecule: '<circle cx="6.6" cy="15.2" r="3"/><circle cx="17.4" cy="15.2" r="3"/><circle cx="12" cy="6.6" r="3"/><path d="M9.4 13.1 10.6 10.7"/><path d="M14.6 13.1 13.4 10.7"/><path d="M9.6 15.2h4.8"/>',
  /** A car seat, back and base. */
  seat: '<path d="M8.5 3.5h3.5a2 2 0 0 1 2 2v7.5H8.5a2 2 0 0 1-2-2v-5.5a2 2 0 0 1 2-2z"/><path d="M6.5 13h9.5a3 3 0 0 1 3 3v1.5H9.5a3 3 0 0 1-3-3z"/><path d="M8.5 17.5v3"/><path d="M17.5 17.5v3"/>',
  /** A headlight housing throwing beams. */
  headlight: '<path d="M4 6.5h4.5a7 7 0 0 1 0 11H4a1 1 0 0 1-1-1v-9a1 1 0 0 1 1-1z"/><path d="M15 8.5h5"/><path d="M15.5 12H21"/><path d="M15 15.5h5"/>',
  /** A wheel with spokes. */
  wheel: '<circle cx="12" cy="12" r="8.5"/><circle cx="12" cy="12" r="3"/><path d="M12 3.5v5.5"/><path d="M12 15v5.5"/><path d="M3.5 12H9"/><path d="M15 12h5.5"/>',
  /** A spray bottle with mist. */
  spray: '<path d="M9 9.5h5a2 2 0 0 1 2 2v7.5a2 2 0 0 1-2 2H9a2 2 0 0 1-2-2v-7.5a2 2 0 0 1 2-2z"/><path d="M10 9.5V6h4"/><path d="M14 6l3.2-1.4"/><path d="M19.5 7.2 21 6.7"/><path d="M19.2 10.2l1.6.3"/><path d="M19.8 3.6 21 3"/>',
  /** A clay block moving across a panel. */
  bar: '<rect x="7" y="9" width="12" height="6.5" rx="2.5"/><path d="M2.5 9h2.5"/><path d="M1.5 12.2h3.5"/><path d="M2.5 15.5h2.5"/>',
  /** Water spots, struck through. */
  spots: '<path d="M8.2 4.6c1.9 2.3 2.9 4 2.9 5.2a2.9 2.9 0 1 1-5.8 0c0-1.2 1-2.9 2.9-5.2z"/><path d="M16.4 11.4c1.5 1.8 2.2 3.1 2.2 4.1a2.2 2.2 0 1 1-4.4 0c0-1 .7-2.3 2.2-4.1z"/><path d="M3.5 20.5 20.5 3.5"/>',
  /** A windshield with a wiper across it. */
  windshield: '<path d="M5.5 6.5h13l2.7 10.2c-5.9 1.7-12.5 1.7-18.4 0z"/><path d="M12 17.8 16.6 10"/><path d="M7.4 9.6 6.6 13"/>',
  /** A side window with drops on it. */
  glass: '<path d="M3 17.5V13l5.4-6.5H21v11z"/><path d="M11.2 10c.9 1.1 1.4 1.9 1.4 2.5a1.4 1.4 0 1 1-2.8 0c0-.6.5-1.4 1.4-2.5z"/><path d="M16.8 11.6c.8 1 1.2 1.6 1.2 2.1a1.2 1.2 0 1 1-2.4 0c0-.5.4-1.1 1.2-2.1z"/>',
  /** An engine block with an intake. */
  engine: '<rect x="3.5" y="10" width="12" height="7.5" rx="1.5"/><path d="M15.5 12.2h2.2l2.8 2.6v2.7h-5"/><path d="M6.5 10V7.2h4.5V10"/><path d="M8.5 7.2h4.5"/>',
  /** A shield protecting a bead of water. */
  shield: '<path d="M12 2.6 19.5 5.4v5.9c0 4.8-3.2 8.1-7.5 9.6-4.3-1.5-7.5-4.8-7.5-9.6V5.4z"/><path d="M12 8.6c1.7 2 2.5 3.3 2.5 4.4a2.5 2.5 0 1 1-5 0c0-1.1.8-2.4 2.5-4.4z"/>',
  /** A faceted gem: hard, glass-like, permanent. */
  gem: '<path d="M6.5 3.5h11l3 5-8.5 12L3.5 8.5z"/><path d="M3.5 8.5h17"/><path d="M9.7 8.5 12 3.7l2.3 4.8L12 20.5"/>',
  /** A seat with sparkles: an interior taken as far as it goes (Showroom Ready Restoration). */
  restore: '<path d="M6 20.5v-4.5h9.5v4.5"/><path d="M7.5 16V8.8a2 2 0 0 1 2-2h2.6a2 2 0 0 1 2 2V16"/><path d="M18.5 3.5v4M16.5 5.5h4"/><path d="M19.5 11.5v2.4M18.3 12.7h2.4"/>',
  /** A panel with two scratches and a spot being worked. */
  scratch: '<rect x="2.5" y="5.5" width="19" height="13" rx="2.5"/><path d="M7 15.8 10.6 9.2"/><path d="M12.4 15.2 14.4 11.4"/><circle cx="17.4" cy="9.6" r="2.2"/>',
  /** A rotary polisher head. */
  polisher: '<circle cx="10" cy="14" r="5.8"/><circle cx="10" cy="14" r="2.2"/><path d="M14.3 10.1 17.8 6.6l3.1 3.1-3.5 3.5"/>',
  /** A polisher lifting swirl marks out of the paint. */
  correct: '<circle cx="9.2" cy="14.6" r="5.4"/><path d="M13.2 10.8 17 7"/><path d="M15.2 5 19 8.8"/><path d="M6 12.8c1.4 1.1 3.2 1.1 4.6 0"/><path d="M6.4 16.6c1.4 1.1 3.2 1.1 4.6 0"/>'
};
function addonIcon(name) {
  return name && ADDON_ICONS[name] || '<circle cx="12" cy="12" r="8.5"/>';
}

// ../config/stain-visit.json
var stain_visit_default = {
  _read_me: [
    "THE STAIN VISIT: a stain booked on its own, or with an interior added (Elijah, December 22). Every number the booking form, the emails and the calendar use for it is here.",
    "The price is always a range, never a total: the customer is told we confirm it from their photos.",
    "What moves it: how many seats or spots, and mold or a severe stain. The size of the vehicle doesn't (Elijah, December 22).",
    'floorDollars: we never quote under this, and where the usual range people see starts ("usually $100 to $250", Elijah, December 22).',
    'typicalDollars: where the range starts for one spot. severeDollars: where it starts for mold or a severe stain. topDollars: the top of the usual range. Answers that reach it get "from" and customText instead of a top price.',
    "types: the kinds of stain on the stain page, in its order. Book Now under one carries it into the form and the booking details. flatDollars: one set price, no range and no questions (a head rest, Elijah, December 22). severe, spots: the answers that kind already gives. Only Elijah sets a flatDollars; every other kind keeps the range.",
    "rangeDollars: how wide the range shown is. spots: what each answer adds to the start of the range. These steps are a first guess, for Elijah to confirm.",
    "interiorOffPercent: off the interior package added to the visit, its size charge included. Never off the stain work, and never with another discount or promo code.",
    "talk: said on the stain page and on the stain step. customText: said on the biggest jobs; {phone} is the business number. Never promise a stain comes out.",
    "The service page's own range (config/services/car-stain-odor-treatment-cincinnati.json) must match floorDollars and topDollars: a test checks it."
  ],
  floorDollars: 100,
  typicalDollars: 125,
  severeDollars: 150,
  topDollars: 250,
  rangeDollars: 50,
  spots: [
    { id: "one", label: "1 seat or spot", dollars: 0 },
    { id: "few", label: "2 or 3", dollars: 25 },
    { id: "many", label: "4 or more", dollars: 50 }
  ],
  types: [
    { id: "water-rings", label: "Water rings" },
    { id: "caked-dirt", label: "Caked-on dirt" },
    { id: "mold", label: "Mold or mildew", severe: true },
    { id: "dark-spots", label: "Dark spots" },
    { id: "one-stain", label: "One stain", spots: "one" },
    { id: "water-stain", label: "Water stain" },
    { id: "seat-marks", label: "Seat marks" },
    { id: "head-rest", label: "Head rest", flatDollars: 100 },
    { id: "cargo-floor", label: "Cargo floor" },
    { id: "under-seat", label: "Under the seat" }
  ],
  talk: "Every stain is different, and we're flexible. Talk to us and we'll work out the best result we can get you, at a price that makes sense.",
  customText: "This one may need a custom quote. Call or text us at {phone} and we'll work it out.",
  interiorOffPercent: 20,
  interiors: ["basic-interior", "full-interior"]
};

// lib/pricing/stainVisit.ts
function readStainVisit(cfg) {
  const bad = (why) => {
    throw new Error(`config/stain-visit.json: ${why}`);
  };
  const { floorDollars: floor, typicalDollars: typical, severeDollars: severe, topDollars: top, rangeDollars: range } = cfg;
  for (const n of [floor, typical, severe, top, range, ...cfg.spots.map((s) => s.dollars)]) {
    if (!Number.isInteger(n) || n < 0) bad("every price must be a whole number of dollars");
  }
  if (!(floor <= typical && typical <= severe && severe + range <= top && range > 0)) bad("floor, typical, severe and top must go up, with room for the range");
  if (!cfg.talk || !cfg.customText.includes("{phone}")) bad("talk needs words, and customText needs {phone}");
  if (!cfg.spots.length || new Set(cfg.spots.map((s) => s.id)).size !== cfg.spots.length) bad("spots need an id each");
  const types = cfg.types;
  if (new Set(types.map((t) => t.id)).size !== types.length) bad("types need an id each");
  for (const t of types) {
    if (!/^[a-z][a-z0-9-]*$/.test(t.id) || !t.label) bad(`type "${t.id}" needs a lowercase id and a label`);
    if (t.flatDollars !== void 0 && !(Number.isInteger(t.flatDollars) && t.flatDollars >= floor && t.flatDollars <= top)) bad(`type "${t.id}": flatDollars must be between floor and top`);
    if (t.spots !== void 0 && !cfg.spots.some((s) => s.id === t.spots)) bad(`type "${t.id}": no spots answer "${t.spots}"`);
  }
  if (!(cfg.interiorOffPercent >= 0 && cfg.interiorOffPercent <= 100)) bad("interiorOffPercent must be 0 to 100");
  for (const id of cfg.interiors) if (findPackage(id)?.category !== "interior") bad(`"${id}" is not an interior package`);
  return cfg;
}
var STAIN_VISIT = readStainVisit(stain_visit_default);
var stainType = (id) => STAIN_VISIT.types.find((t) => t.id === id);
function stainAnswers(x) {
  const a = x;
  if (!a) return null;
  const type = stainType(a.type);
  if (a.type !== void 0 && a.type !== null && !type) return null;
  if (type?.flatDollars) return { spots: STAIN_VISIT.spots[0].id, severe: false, type: type.id };
  return STAIN_VISIT.spots.some((s) => s.id === a.spots) && typeof a.severe === "boolean" ? { spots: a.spots, severe: a.severe, ...type ? { type: type.id } : {} } : null;
}
function stainInterior(packageId, sizeId) {
  const p = findPackage(packageId);
  if (!p || !STAIN_VISIT.interiors.includes(p.id)) return null;
  const listCents = p.priceCents + (sizeId ? vehicleSize(sizeId)?.upchargeCents ?? 0 : 0);
  return { id: p.id, name: p.name, listCents, priceCents: listCents - Math.round(listCents * STAIN_VISIT.interiorOffPercent / 100) };
}
function stainEstimate(job) {
  const a = stainAnswers(job.stain);
  if (!a) return null;
  const c2 = STAIN_VISIT;
  const type = stainType(a.type), flat = type?.flatDollars;
  const low = flat ?? (a.severe ? c2.severeDollars : c2.typicalDollars) + c2.spots.find((s) => s.id === a.spots).dollars;
  const high = flat ?? low + c2.rangeDollars;
  return {
    lowCents: low * 100,
    highCents: high * 100,
    /** One set price (a head rest), not a range. */
    flat: flat !== void 0,
    type: type?.label ?? null,
    /** It can pass the usual range, so there is no top price to show: they talk to us. */
    custom: flat === void 0 && high >= c2.topDollars,
    interior: job.packageIds?.[0] ? stainInterior(job.packageIds[0], job.sizeId) : null
  };
}
function stainMinutes(job, holdMin) {
  const p = job.packageIds?.[0] ? findPackage(job.packageIds[0]) : void 0;
  if (!p) return holdMin;
  const stain = Math.max(...findAddon("stain").tiers.map((t) => t.durationMin));
  return Math.max(holdMin, p.durationMin + (vehicleSize(job.sizeId ?? "")?.extraMin ?? 0) + stain);
}
var STAIN_NEXT = "We\u2019ll confirm the price after your photos, before we start.";
var STAIN_FLAT_NEXT = "That\u2019s a set price for the stain work.";
var stainNext = (e, phone) => e.flat ? STAIN_FLAT_NEXT : e.custom ? STAIN_VISIT.customText.replace("{phone}", phone) : STAIN_NEXT;
var STAIN_FEES = "Any travel, weekend or rush fee, and sales tax, are added.";

// lib/pricing/minimum.ts
function workCents(vehicles) {
  return vehicles.reduce((sum, v) => {
    const ids = v.packageIds ?? [];
    const extras = v.addons ?? [];
    const flat = glassOnly(ids, extras.map((a) => a.addonId));
    const size = flat || !v.sizeId ? 0 : vehicleSize(v.sizeId)?.upchargeCents ?? 0;
    const packages = ids.reduce((s, id) => s + (findPackage(id)?.priceCents ?? 0), 0);
    const more = extras.reduce((s, a) => {
      const tier = findAddon(a.addonId)?.tiers.find((t) => t.id === a.tierId);
      return s + (tier ? tierPriceFor(tier, ids) ?? 0 : 0);
    }, 0);
    return sum + size + packages + more;
  }, 0);
}
function belowMinimum(vehicles) {
  const min = DEFAULT_RULES.minBookingCents;
  return workCents(vehicles) >= min ? null : `Our smallest visit is $${min / 100}. Add something else to keep going.`;
}

// lib/pricing/wire.ts
var WIRE_LIMITS = {
  maxVehicles: 6,
  maxPackagesPerVehicle: 4,
  maxAddonsPerVehicle: 24,
  maxLabel: 60,
  maxName: 80,
  maxEmail: 120,
  maxLine1: 120,
  maxCity: 60,
  maxRegion: 30,
  maxPromo: 32,
  /** Planned minutes into the arrival window. The window is an hour; twice that is plainly wrong. */
  maxArrivalLateMin: 120,
  /**
   * How far ahead a slot may be. Past this it is a conversation, not a form.
   * config/scheduling.json: acceptAheadDays, kept a little above the form's
   * bookAheadDays (the build refuses it lower).
   */
  maxDaysAhead: SCHEDULING.acceptAheadDays,
  /**
   * ZIPs we will price. Ohio is 43000 to 45999, Kentucky 40000 to 42799,
   * Indiana 46000 to 47999. Everything else is outside the twelve hour
   * radius by geography alone, and would otherwise be taxed at a guessed
   * rate, which is worse than a polite refusal.
   */
  zipPattern: /^4[0-7]\d{3}$/
};
var DAY = 864e5;
var isObj = (v) => typeof v === "object" && v !== null && !Array.isArray(v);
var str = (v, max) => {
  if (typeof v !== "string") return null;
  const s = v.trim();
  return s.length <= max ? s : null;
};
function normalisePhone(raw) {
  if (typeof raw !== "string") return null;
  let digits = raw.replace(/\D/g, "");
  if (digits.length === 11 && digits.startsWith("1")) digits = digits.slice(1);
  if (digits.length !== 10) return null;
  if (/^[01]/.test(digits)) return null;
  return "+1" + digits;
}
var EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
var ADVICE_HOLD_MIN = 240;
var ADVICE_NEXT = "We\u2019re looking forward to your detail. We\u2019ll give you an on-site inspection to see what your vehicle needs, and you can go forward or not, depending on what you think is the best fit for you and your family.";
var ADVICE_DECLINE = "If you decide not to, you only pay the travel fee, plus tax.";
function adviceNext(travel) {
  return travel.measured && travel.travelCents === 0 ? ADVICE_NEXT : `${ADVICE_NEXT} ${ADVICE_DECLINE}`;
}
function adviceMinutes(cart, workMin) {
  const v = cart.vehicles?.[0];
  return v?.stain ? stainMinutes(v, ADVICE_HOLD_MIN) : Math.max(workMin || 0, ADVICE_HOLD_MIN);
}
function validateWire(body, opts) {
  const fail = (error, message) => ({ ok: false, error, message });
  if (!isObj(body)) return fail("bad_body", "The request was not understood.");
  const cart = body["cart"];
  if (!isObj(cart)) return fail("empty_cart", "Nothing to price.");
  const rawVehicles = cart["vehicles"];
  if (!Array.isArray(rawVehicles) || rawVehicles.length === 0) return fail("empty_cart", "Nothing to price.");
  if (rawVehicles.length > WIRE_LIMITS.maxVehicles) {
    return fail("too_many_vehicles", `We can book up to ${WIRE_LIMITS.maxVehicles} vehicles online. Ask us about more.`);
  }
  const kind = cart["kind"] === "inquiry" ? "inquiry" : cart["kind"] === "advice" ? "advice" : "booking";
  const vehicles = [];
  let anything = false;
  const bare = [];
  for (const rv of rawVehicles) {
    if (!isObj(rv)) return fail("bad_vehicle", "A vehicle entry was not understood.");
    const v = {};
    if (rv["label"] !== void 0) {
      const label = str(rv["label"], WIRE_LIMITS.maxLabel);
      if (label === null) return fail("bad_label", "That vehicle description is too long.");
      if (label) v.label = label;
    }
    if (rv["sizeId"] !== void 0 && rv["sizeId"] !== null) {
      if (typeof rv["sizeId"] !== "string" || !vehicleSize(rv["sizeId"])) {
        return fail("unknown_size", "That vehicle size is not one we offer.");
      }
      v.sizeId = rv["sizeId"];
    }
    let pkgIds = rv["packageIds"] ?? [];
    let legacyAddons = null;
    if (Array.isArray(pkgIds) && pkgIds.some((id) => typeof id === "string" && LEGACY_PACKAGES[id])) {
      const raw = Array.isArray(rv["addons"]) ? rv["addons"] : [];
      const ok = raw.filter((a) => !!a && typeof a.addonId === "string" && typeof a.tierId === "string");
      const up = upgradeLegacy(pkgIds.filter((id) => typeof id === "string"), ok);
      pkgIds = up.packageIds;
      legacyAddons = up.addons;
    }
    if (!Array.isArray(pkgIds)) return fail("bad_packages", "Packages were not understood.");
    if (pkgIds.length > WIRE_LIMITS.maxPackagesPerVehicle) return fail("bad_packages", "Too many packages on one vehicle.");
    const seenCat = /* @__PURE__ */ new Set();
    const seenPkg = /* @__PURE__ */ new Set();
    const packageIds = [];
    for (const id of pkgIds) {
      if (typeof id !== "string") return fail("bad_packages", "Packages were not understood.");
      const p = findPackage(id);
      if (!p) return fail("unknown_package", "One of those packages does not exist.");
      if (p.comingSoon) {
        return fail("not_bookable_yet", `${p.name} is not bookable yet. You can register interest and book the rest.`);
      }
      if (seenPkg.has(p.id)) return fail("duplicate_package", `${p.name} is on the same vehicle twice.`);
      if (seenCat.has(p.category)) {
        return fail("one_per_category", `Pick one ${p.category} package per vehicle.`);
      }
      seenPkg.add(p.id);
      seenCat.add(p.category);
      packageIds.push(p.id);
    }
    v.packageIds = packageIds;
    const rawAddons = legacyAddons ?? rv["addons"] ?? [];
    if (!Array.isArray(rawAddons)) return fail("bad_addons", "Add-ons were not understood.");
    if (rawAddons.length > WIRE_LIMITS.maxAddonsPerVehicle) return fail("bad_addons", "Too many add-ons on one vehicle.");
    const seenAddon = /* @__PURE__ */ new Set();
    const addons = [];
    for (const ra of rawAddons) {
      if (!isObj(ra) || typeof ra["addonId"] !== "string" || typeof ra["tierId"] !== "string") {
        return fail("bad_addons", "Add-ons were not understood.");
      }
      const def = findAddon(ra["addonId"]);
      if (!def) return fail("unknown_addon", "One of those add-ons does not exist.");
      if (!isSelectable(def)) return fail("addon_unavailable", `${def.name} is not available right now.`);
      const tier = def.tiers.find((t) => t.id === ra["tierId"]);
      if (!tier || tier.priceCents === null) return fail("unknown_addon", `${def.name} does not have that option.`);
      if (seenAddon.has(def.id)) return fail("duplicate_addon", `${def.name} is on the same vehicle twice.`);
      seenAddon.add(def.id);
      addons.push({ addonId: def.id, tierId: tier.id });
    }
    v.addons = addons;
    if (rv["correction"] !== void 0 && rv["correction"] !== null) {
      const rc = rv["correction"];
      if (!isObj(rc) || typeof rc["tierId"] !== "string" || typeof rc["coatingId"] !== "string") {
        return fail("bad_correction", "Correction options were not understood.");
      }
      const host = findPackage("showroom-exterior");
      if (!host || host.comingSoon) {
        return fail("not_bookable_yet", "Paint correction is not bookable yet. You can register interest.");
      }
      if (!findCorrectionTier(rc["tierId"]) || !findCoatingTerm(rc["coatingId"])) {
        return fail("unknown_correction", "That correction option does not exist.");
      }
      v.correction = {
        tierId: rc["tierId"],
        coatingId: rc["coatingId"],
        ...rc["noGarage"] === true ? { noGarage: true } : {}
      };
    }
    if (rv["stain"] !== void 0 && rv["stain"] !== null) {
      const stain = stainAnswers(rv["stain"]);
      if (!stain || kind !== "advice" || rawVehicles.length !== 1 || addons.length || v.correction || packageIds.length > 1 || packageIds.some((id) => !STAIN_VISIT.interiors.includes(id))) {
        return fail("bad_stain", "The stain questions were not understood.");
      }
      v.stain = stain;
    }
    const has = Boolean(packageIds.length || addons.length || v.correction);
    if (has) anything = true;
    bare.push(!has);
    vehicles.push(v);
  }
  if (!anything && kind !== "advice") return fail("empty_cart", "Pick at least one service.");
  const small = kind === "booking" ? belowMinimum(vehicles) : null;
  if (small) return fail("below_minimum", small);
  const droppedVehicles = [];
  if (anything && kind !== "advice" && bare.some(Boolean)) {
    bare.forEach((b, i) => {
      if (b) droppedVehicles.push(i + 1);
    });
    for (let i = vehicles.length - 1; i >= 0; i--) if (bare[i]) vehicles.splice(i, 1);
  }
  let slot = null;
  const rawSlot = cart["slot"];
  const badTime = (t) => typeof t !== "number" || !Number.isFinite(t) ? fail("bad_slot", "That time was not understood.") : t <= opts.nowMs ? fail("slot_in_past", "That time has already passed. Pick another.") : t > opts.nowMs + WIRE_LIMITS.maxDaysAhead * DAY ? fail("slot_too_far", "That is further ahead than we book online. Ask us.") : null;
  if (rawSlot !== void 0 && rawSlot !== null) {
    const bad = badTime(rawSlot);
    if (bad) return bad;
    slot = Math.round(rawSlot);
  }
  if (kind === "inquiry" && slot !== null) {
    return fail("inquiry_has_slot", "A request cannot carry a fixed time.");
  }
  let arrivalLateMin = 0;
  const rawLate = cart["arrivalLateMin"];
  if (rawLate !== void 0 && rawLate !== null && rawLate !== 0) {
    if (typeof rawLate !== "number" || !Number.isFinite(rawLate) || rawLate < 0 || rawLate > WIRE_LIMITS.maxArrivalLateMin) {
      return fail("bad_arrival", "That time was not understood.");
    }
    if (slot !== null) arrivalLateMin = Math.round(rawLate);
  }
  const payInFull = opts.mode === "pay_now";
  if (payInFull && slot === null) {
    return fail("inquiry_cannot_prepay", "We do not take payment in full for a time that is not confirmed yet.");
  }
  if (payInFull && kind === "advice") {
    return fail("advice_cannot_prepay", "We do not take payment before we have recommended anything.");
  }
  let visits;
  if (cart["visits"] !== void 0 && cart["visits"] !== null) {
    const n = cart["visits"];
    if (typeof n !== "number" || !Number.isInteger(n) || n < 1 || n > vehicles.length) {
      return fail("bad_visits", "Separate visits were not understood.");
    }
    visits = n;
  }
  let laterSlots;
  const rawLater = cart["laterSlots"];
  if (rawLater !== void 0 && rawLater !== null) {
    if (!Array.isArray(rawLater) || !rawLater.length || kind !== "booking" || slot === null || rawLater.length !== vehicles.length - 1 || visits !== vehicles.length) {
      return fail("bad_visits", "Separate visits were not understood.");
    }
    for (const t of rawLater) {
      const bad = badTime(t);
      if (bad) return bad;
    }
    laterSlots = rawLater.map((t) => Math.round(t));
  }
  let promoCode = null;
  if (cart["promoCode"] !== void 0 && cart["promoCode"] !== null) {
    const code = str(cart["promoCode"], WIRE_LIMITS.maxPromo);
    if (code === null) return fail("bad_promo", "That promo code is too long to be one of ours.");
    promoCode = vehicles[0]?.stain ? null : code || null;
  }
  let offer;
  let thirdRow = false;
  if (cart["offer"] !== void 0 && cart["offer"] !== null) {
    const o = liveOffer(cart["offer"]);
    if (!o) return fail("offer_unavailable", "This offer isn't available right now.");
    const v = vehicles[0];
    if (kind === "advice" || vehicles.length !== 1 || v.packageIds?.join() !== o.packageId || v.addons?.length || v.correction) {
      return fail("offer_mismatch", "This offer covers one vehicle and one service.");
    }
    offer = o.id;
    if (typeof cart["thirdRow"] !== "boolean") return fail("offer_third_row", "Tell us whether the vehicle has a third row.");
    thirdRow = cart["thirdRow"];
    if (thirdRow) v.sizeId = THIRD_ROW_SIZE.id;
    else delete v.sizeId;
    promoCode = null;
  }
  let source = null;
  if (typeof cart["source"] === "string") source = sourceKey(cart["source"]) || null;
  let address = null;
  let zip = null;
  const rawAddr = cart["address"];
  if (rawAddr !== void 0 && rawAddr !== null) {
    if (!isObj(rawAddr)) return fail("bad_address", "The address was not understood.");
    const line1 = str(rawAddr["line1"], WIRE_LIMITS.maxLine1);
    const city = str(rawAddr["city"], WIRE_LIMITS.maxCity);
    const region = str(rawAddr["region"] ?? "", WIRE_LIMITS.maxRegion);
    const z = str(rawAddr["zip"], 10);
    if (line1 === null || city === null || region === null || z === null) {
      return fail("bad_address", "Part of the address is too long.");
    }
    address = { line1, city, region, zip: z };
    zip = z;
  }
  if (opts.requireAddress !== false) {
    if (!address || !address.line1 || !address.city) {
      return fail("missing_address", "We need the address the vehicle will be at.");
    }
  }
  if (zip === null && typeof cart["zip"] === "string") zip = cart["zip"].trim();
  if (opts.requireAddress !== false || zip !== null) {
    if (!zip || !/^\d{5}$/.test(zip)) return fail("bad_zip", "We need a 5 digit ZIP so we can work out tax and travel.");
    if (!WIRE_LIMITS.zipPattern.test(zip)) {
      return fail("zip_out_of_area", "That ZIP is outside the area we can drive to. Ask us if you think that is wrong.");
    }
  }
  let contact = { name: "", phone: "" };
  const rawContact = body["contact"];
  if (opts.requireContact !== false || rawContact !== void 0) {
    if (!isObj(rawContact)) return fail("missing_contact", "We need a name and a phone number.");
    const name = str(rawContact["name"], WIRE_LIMITS.maxName);
    if (!name) return fail("bad_name", "We need your name.");
    const phone = normalisePhone(rawContact["phone"]);
    if (!phone) return fail("bad_phone", "That does not look like a US phone number.");
    contact = { name, phone };
    if (rawContact["email"] !== void 0 && rawContact["email"] !== null && rawContact["email"] !== "") {
      const email = str(rawContact["email"], WIRE_LIMITS.maxEmail);
      if (!email || !EMAIL.test(email)) return fail("bad_email", "That email address does not look right.");
      contact.email = email.toLowerCase();
    }
  }
  const consent = {};
  const rawConsent = body["consent"];
  if (isObj(rawConsent)) {
    if (typeof rawConsent["termsVersion"] === "string") consent.termsVersion = rawConsent["termsVersion"].slice(0, 20);
    if (typeof rawConsent["sms"] === "boolean") consent.sms = rawConsent["sms"];
    if (typeof rawConsent["marketing"] === "boolean") consent.marketing = rawConsent["marketing"];
    if (typeof rawConsent["media"] === "boolean") consent.media = rawConsent["media"];
    if (rawConsent["mandateAccepted"] === true) consent.mandateAccepted = true;
  }
  const clean = {
    vehicles,
    zip,
    slot,
    kind,
    ...arrivalLateMin ? { arrivalLateMin } : {},
    ...visits !== void 0 ? { visits } : {},
    ...laterSlots ? { laterSlots } : {},
    ...promoCode ? { promoCode } : {},
    ...offer ? { offer, thirdRow } : {},
    ...source ? { source } : {},
    ...address ? { address } : {},
    payInFull
  };
  return { ok: true, booking: { cart: clean, contact, consent, kind, payInFull, ...droppedVehicles.length ? { droppedVehicles } : {} } };
}
function driveTooFar(oneWayMinutes) {
  return typeof oneWayMinutes === "number" && oneWayMinutes > MAX_ONE_WAY_MINUTES;
}

// lib/site/legal.ts
var LEGAL = {
  /*
   * The date each document last CHANGED, not the date it was last built.
   *
   * These move independently and only when the wording actually differs,
   * because the terms date is what a consent record points at: bumping it
   * for an unchanged document sends somebody looking for a version that
   * says exactly what the old one said. `legal.test.ts` compares the built
   * page against legal.lock.json and fails the build if the words moved and
   * the date did not.
   *
   * Both are 2026-09-14 because Stripe and Resend came back on together: the
   * terms describe taking a card again, and the privacy policy names two
   * more processors.
   */
  termsEffective: "2026-12-22",
  // 2026-12-22: section 11 names the review request, and offers and rebooking reminders for those who tick the offers box.
  // 2026-12-22: section 7 says what we mean by steam clean or sanitize, and what we don't promise.
  // 2026-12-22: section 5 has no cancellation or late move fee; we may choose not to serve someone who cancels (also section 12).
  // 2026-12-22: section 3 says when a start costs more, with the $20 Friday to Sunday fee.
  // 2026-12-22: early, late and weekend starts and ad prices (section 3), photos under the terms tick on ad pages (section 10), each text box its own (section 11).
  // 2026-11-25: gift cards last 5 years from purchase (the date is printed on the card), not "never expire".
  // 2026-11-23: section 4 has the gift card rules while gift cards are sold online (giftCardSales).
  // 2026-11-14: section 11 describes the text program for the toll-free number verification.
  // 2026-11-09: Google Analytics and Microsoft Clarity behind a consent
  // banner, and the arrival source kept for the visit.
  // 2026-11-10: a question started mid-booking is carried to the question
  // form (now on faq.html) for one page load.
  // 2026-11-10: the booking form checks the National Weather Service forecast
  // at the detail's approximate location (weatherCheck). Same day as the
  // entry above and neither was live yet, so the date stands.
  // 2026-11-10 (round 15): checkout details of a booking left unfinished
  // reach the owner for one follow-up (checkoutFollowUp), and "where you
  // heard about us" is collected. Same day again, nothing live yet, so the
  // date stands.
  // 2026-11-11 (session audit): bookings are written to our private booking
  // calendar (Google Calendar), answers given after booking ("Help us get
  // ready") are collected, Resend's role is stated without reminders that do
  // not exist, and the record of what was agreed names the terms' date.
  // 2026-11-11 (later): A/B tests (config/experiments.json) remember which
  // version a visitor saw and send it with a booking. Same day, nothing live.
  privacyEffective: "2026-12-23"
  // 2026-12-23: the Meta Pixel, for Facebook and Instagram ads, behind the banner (adPixel).
  // 2026-12-22 (with the GoHighLevel feed): the customer management provider also gets bookings, contact details and texting choices (the GoHighLevel feed).
  // 2026-12-22: picks remembered for the visit; what an unfinished booking sends, and that we may call; the text boxes; the ad pages' third row.
  // 2026-12-21: name and email are asked at the start of booking, and an unfinished booking gets one email to the customer (checkoutFollowUp).
  // 2026-11-25: Amazon Pay named while it is offered for gift cards.
  // 2026-11-23: Stripe for gift cards, and what a gift card purchase collects (giftCardSales).
  // 2026-11-14: opt-in data "will not be shared with any third parties or affiliates" (no carve-out), and a text messaging provider in the list.
};
function longDate(iso) {
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString("en-US", {
    month: "long",
    day: "numeric",
    year: "numeric",
    timeZone: "UTC"
  });
}

// lib/site/legalFingerprint.ts
function legalFingerprint(html) {
  const text = html.replace(/<script[\s\S]*?<\/script>/gi, " ").replace(/<style[\s\S]*?<\/style>/gi, " ").replace(/<!--[\s\S]*?-->/g, " ").replace(/<[^>]+>/g, " ").replace(/Effective [A-Z][a-z]+ \d{1,2}, \d{4}(?: &middot; | · )(?:Version|Last updated) [\w, -]+/g, " ").replace(/&[a-z]+;|&#\d+;/g, " ").replace(/\s+/g, " ").trim();
  let a = 2166136261;
  let b = 16777619;
  for (let i = 0; i < text.length; i++) {
    const c2 = text.charCodeAt(i);
    a = Math.imul(a ^ c2, 16777619) >>> 0;
    b = Math.imul(b ^ c2, 2166136261) >>> 0;
  }
  return a.toString(16).padStart(8, "0") + b.toString(16).padStart(8, "0");
}

// lib/booking/ics.ts
var DAY_MS2 = 864e5;
function parseTime(value, params, fallbackZone) {
  const v = value.trim();
  const dateOnly = /^(\d{4})(\d{2})(\d{2})$/.exec(v);
  if (dateOnly && (params["VALUE"] === "DATE" || v.length === 8)) {
    const [, y2, mo2, d2] = dateOnly;
    return {
      ms: zonedToUtc(Number(y2), Number(mo2), Number(d2), 0, 0, 0, fallbackZone),
      allDay: true
    };
  }
  const dt = /^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})(Z)?$/.exec(v);
  if (!dt) return null;
  const [, y, mo, d, h, mi, s, z] = dt;
  if (z) {
    return { ms: Date.UTC(+y, +mo - 1, +d, +h, +mi, +s), allDay: false };
  }
  const zone = usableZone(params["TZID"], fallbackZone);
  return { ms: zonedToUtc(+y, +mo, +d, +h, +mi, +s, zone), allDay: false };
}
var WINDOWS_ZONES = {
  "eastern standard time": "America/New_York",
  "eastern daylight time": "America/New_York",
  "us eastern standard time": "America/Indiana/Indianapolis",
  "central standard time": "America/Chicago",
  "mountain standard time": "America/Denver",
  "pacific standard time": "America/Los_Angeles",
  "utc": "UTC",
  "gmt standard time": "Europe/London"
};
var zoneOk = /* @__PURE__ */ new Map();
function usableZone(tzid, fallbackZone) {
  if (!tzid) return fallbackZone;
  const mapped = WINDOWS_ZONES[tzid.trim().toLowerCase()];
  if (mapped) return mapped;
  let ok = zoneOk.get(tzid);
  if (ok === void 0) {
    try {
      new Intl.DateTimeFormat("en-US", { timeZone: tzid });
      ok = true;
    } catch {
      ok = false;
    }
    zoneOk.set(tzid, ok);
  }
  return ok ? tzid : fallbackZone;
}
function parseDuration(v) {
  const m = /^([+-])?P(?:(\d+)W)?(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?$/.exec(v.trim());
  if (!m) return null;
  const sign = m[1] === "-" ? -1 : 1;
  const ms = (Number(m[2] ?? 0) * 7 * 86400 + Number(m[3] ?? 0) * 86400 + Number(m[4] ?? 0) * 3600 + Number(m[5] ?? 0) * 60 + Number(m[6] ?? 0)) * 1e3;
  return sign * ms;
}
function readLines(text) {
  const unfolded = text.replace(/\r\n/g, "\n").replace(/\n[ \t]/g, "");
  const out = [];
  for (const line of unfolded.split("\n")) {
    if (!line) continue;
    const colon = line.indexOf(":");
    if (colon < 0) continue;
    const head = line.slice(0, colon);
    const value = line.slice(colon + 1);
    const bits = head.split(";");
    const name = (bits[0] ?? "").toUpperCase();
    const params = {};
    for (const bit of bits.slice(1)) {
      const eq = bit.indexOf("=");
      if (eq < 0) continue;
      params[bit.slice(0, eq).toUpperCase()] = bit.slice(eq + 1).replace(/^"|"$/g, "");
    }
    out.push({ name, params, value });
  }
  return out;
}
function collectEvents(lines, zone) {
  const events = [];
  let cur = null;
  let depth = 0;
  for (const line of lines) {
    if (line.name === "BEGIN") {
      if (line.value === "VEVENT") {
        cur = {
          uid: "",
          start: null,
          end: null,
          durationMs: null,
          rrule: null,
          exDates: [],
          rDates: [],
          recurrenceId: null,
          cancelled: false,
          transparent: false
        };
        depth = 0;
      } else if (cur) {
        depth++;
      }
      continue;
    }
    if (line.name === "END") {
      if (line.value === "VEVENT" && cur) {
        events.push(cur);
        cur = null;
      } else if (cur && depth > 0) {
        depth--;
      }
      continue;
    }
    if (!cur || depth > 0) continue;
    switch (line.name) {
      case "UID":
        cur.uid = line.value;
        break;
      case "DTSTART":
        cur.start = parseTime(line.value, line.params, zone);
        break;
      case "DTEND":
        cur.end = parseTime(line.value, line.params, zone);
        break;
      case "DURATION":
        cur.durationMs = parseDuration(line.value);
        break;
      case "RRULE":
        cur.rrule = line.value;
        break;
      case "RECURRENCE-ID":
        cur.recurrenceId = parseTime(line.value, line.params, zone);
        break;
      case "STATUS":
        if (line.value.toUpperCase() === "CANCELLED") cur.cancelled = true;
        break;
      case "TRANSP":
        if (line.value.toUpperCase() === "TRANSPARENT") cur.transparent = true;
        break;
      case "EXDATE":
        for (const v of line.value.split(",")) {
          const t = parseTime(v, line.params, zone);
          if (t) cur.exDates.push(t.ms);
        }
        break;
      case "RDATE":
        for (const v of line.value.split(",")) {
          const t = parseTime(v, line.params, zone);
          if (t) cur.rDates.push(t.ms);
        }
        break;
      default:
        break;
    }
  }
  return events;
}
var WEEKDAY = { SU: 0, MO: 1, TU: 2, WE: 3, TH: 4, FR: 5, SA: 6 };
function parseRule(text, zone) {
  const parts = {};
  for (const bit of text.split(";")) {
    const eq = bit.indexOf("=");
    if (eq > 0) parts[bit.slice(0, eq).toUpperCase()] = bit.slice(eq + 1);
  }
  const freq = (parts["FREQ"] ?? "").toUpperCase();
  if (!freq) return null;
  const untilRaw = parts["UNTIL"];
  const until = untilRaw ? parseTime(untilRaw, {}, zone)?.ms ?? null : null;
  return {
    freq,
    interval: Math.max(1, Number(parts["INTERVAL"] ?? 1)),
    count: parts["COUNT"] ? Number(parts["COUNT"]) : null,
    until,
    byDay: (parts["BYDAY"] ?? "").split(",").map((d) => WEEKDAY[d.replace(/^[+-]?\d+/, "").toUpperCase()]).filter((n) => n !== void 0),
    byMonthDay: (parts["BYMONTHDAY"] ?? "").split(",").map(Number).filter((n) => Number.isFinite(n) && n !== 0)
  };
}
function expand(startMs, rule, from, to, cap) {
  const out = [];
  const hardEnd = rule.until !== null ? Math.min(to, rule.until) : to;
  if (startMs > hardEnd) return out;
  let emitted = 0;
  const push = (ms) => {
    if (rule.count !== null && emitted >= rule.count) return false;
    emitted++;
    if (ms >= from && ms <= hardEnd) out.push(ms);
    return true;
  };
  if (rule.freq === "DAILY") {
    const step = rule.interval * DAY_MS2;
    let ms = startMs;
    if (rule.count === null && from > startMs) {
      ms = startMs + Math.floor((from - startMs) / step) * step;
    }
    for (let i = 0; i < cap && ms <= hardEnd; i++, ms += step) {
      if (!push(ms)) break;
    }
    return out;
  }
  if (rule.freq === "WEEKLY") {
    const week = rule.interval * 7 * DAY_MS2;
    const days = rule.byDay.length ? rule.byDay : [new Date(startMs).getUTCDay()];
    let anchor = startMs;
    if (rule.count === null && from - week > startMs) {
      anchor = startMs + Math.floor((from - week - startMs) / week) * week;
    }
    for (let i = 0; i < cap && anchor <= hardEnd + week; i++, anchor += week) {
      const base = new Date(anchor);
      for (const d of days) {
        const shift = (d - base.getUTCDay() + 7) % 7;
        const ms = anchor + shift * DAY_MS2;
        if (ms < startMs) continue;
        if (ms > hardEnd) continue;
        if (!push(ms)) return out;
      }
    }
    return out;
  }
  if (rule.freq === "MONTHLY" || rule.freq === "YEARLY") {
    const stepMonths = rule.freq === "YEARLY" ? 12 * rule.interval : rule.interval;
    const d0 = new Date(startMs);
    for (let i = 0; i < cap; i++) {
      const ms = Date.UTC(
        d0.getUTCFullYear(),
        d0.getUTCMonth() + i * stepMonths,
        rule.byMonthDay[0] ?? d0.getUTCDate(),
        d0.getUTCHours(),
        d0.getUTCMinutes(),
        d0.getUTCSeconds()
      );
      if (ms > hardEnd) break;
      if (!push(ms)) break;
    }
    return out;
  }
  return out;
}
function parseIcsBusy(text, opts) {
  const zone = opts.timeZone ?? "America/New_York";
  const cap = opts.maxOccurrences ?? 400;
  const events = collectEvents(readLines(text), zone);
  const overridden = /* @__PURE__ */ new Set();
  for (const e of events) {
    if (e.recurrenceId) overridden.add(`${e.uid}@${e.recurrenceId.ms}`);
  }
  const raw = [];
  for (const e of events) {
    if (e.cancelled || e.transparent || !e.start) continue;
    if (e.start.allDay && !opts.includeAllDay) continue;
    let lengthMs;
    if (e.end) lengthMs = e.end.ms - e.start.ms;
    else if (e.durationMs !== null) lengthMs = e.durationMs;
    else lengthMs = e.start.allDay ? DAY_MS2 : 0;
    if (lengthMs <= 0) lengthMs = e.start.allDay ? DAY_MS2 : 30 * 60 * 1e3;
    const starts = [];
    if (e.rrule && !e.recurrenceId) {
      const rule = parseRule(e.rrule, zone);
      if (rule) starts.push(...expand(e.start.ms, rule, opts.from - lengthMs, opts.to, cap));
    } else {
      starts.push(e.start.ms);
    }
    starts.push(...e.rDates);
    for (const s of starts) {
      if (e.exDates.includes(s)) continue;
      if (!e.recurrenceId && overridden.has(`${e.uid}@${s}`)) continue;
      const end = s + lengthMs;
      if (end <= opts.from || s >= opts.to) continue;
      raw.push({ start: Math.max(s, opts.from), end: Math.min(end, opts.to) });
    }
  }
  return mergeBusy(raw);
}
function mergeBusy(list) {
  if (!list.length) return [];
  const sorted = list.slice().sort((a, b) => a.start - b.start);
  const out = [{ ...sorted[0] }];
  for (const next of sorted.slice(1)) {
    const last = out[out.length - 1];
    if (next.start <= last.end) last.end = Math.max(last.end, next.end);
    else out.push({ ...next });
  }
  return out;
}

// lib/availability/crew.ts
var OWNER = {
  id: "owner",
  name: "Elijah",
  does: ["*"],
  availabilityCalendarId: "",
  bookingsCalendarId: "",
  alsoBusyIds: [],
  owner: true,
  noFeeStarts: null,
  arrivalWindowMin: ARRIVAL_WINDOW_MIN
};
var FULL_DAYS = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"];
function dayIndex(word) {
  if (!/^[a-z]{3,}$/.test(word)) return -1;
  return FULL_DAYS.findIndex((d) => d.startsWith(word));
}
function parseDays(text) {
  const out = /* @__PURE__ */ new Set();
  for (const part of text.toLowerCase().split(",").map((x) => x.trim()).filter(Boolean)) {
    const names = part.split("-").map((x) => x.trim());
    if (names.length > 2) return null;
    const [a, b] = names.map(dayIndex);
    if (a === void 0 || a < 0 || b !== void 0 && b < 0) return null;
    for (let i = a, n = 0; n < 7; i = (i + 1) % 7, n++) {
      out.add(i);
      if (b === void 0 || i === b) break;
    }
  }
  return out.size ? [...out].sort((x, y) => x - y) : null;
}
function parseRanges(text) {
  const parts = String(text ?? "").split(";").map((x) => x.trim()).filter(Boolean);
  if (!parts.length) return null;
  const out = [];
  for (const part of parts) {
    const m = /^(?:([A-Za-z,\s-]+?)\s+)?(\d{1,2}):(\d{2})\s*-\s*(\d{1,2}):(\d{2})$/.exec(part);
    if (!m) return null;
    const days = m[1] ? parseDays(m[1]) : null;
    if (m[1] && !days) return null;
    if (Number(m[3]) > 59 || Number(m[5]) > 59) return null;
    const fromMin = Number(m[2]) * 60 + Number(m[3]);
    const toMin = Number(m[4]) * 60 + Number(m[5]);
    if (!(fromMin <= toMin && toMin < 24 * 60)) return null;
    out.push({ days, fromMin, toMin });
  }
  return out;
}
function waivesFeeAt(d, startMs) {
  return waivesTimeFee(d, localMinutesOfDay(startMs), localWeekday(startMs, "America/New_York"));
}
function waivesTimeFee(d, startMinutesLocal, weekday) {
  return Boolean(d?.noFeeStarts?.some((r) => startMinutesLocal >= r.fromMin && startMinutesLocal <= r.toMin && (!r.days || weekday === void 0 || r.days.includes(weekday))));
}
var CAL_ID = /^[\w.+-]+@[\w.-]+$/;
function slug(name) {
  return name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 30);
}
function parseDetailers(raw) {
  const problems = [];
  let list = [];
  const text = String(raw ?? "").trim();
  if (text) {
    try {
      const parsed = JSON.parse(text);
      if (Array.isArray(parsed)) list = parsed;
      else problems.push("DETAILERS must be a list, in [ square brackets ]");
    } catch {
      problems.push("DETAILERS is not valid JSON");
    }
  }
  const crew = [];
  let ownerPlaced = false;
  const seen = /* @__PURE__ */ new Set();
  list.forEach((entry, i) => {
    const e = entry ?? {};
    if (e["owner"] === true) {
      if (!ownerPlaced) crew.push({ ...OWNER, name: String(e["name"] || OWNER.name).slice(0, 40), arrivalWindowMin: windowOf(e, OWNER.name, problems) });
      ownerPlaced = true;
      return;
    }
    const name = String(e["name"] ?? "").trim().slice(0, 40);
    const availability = String(e["availability"] ?? "").trim();
    const bookings = String(e["bookings"] ?? "").trim();
    const id = slug(name);
    if (!name || !id) return problems.push(`entry ${i + 1} has no name`);
    if (id === OWNER.id || seen.has(id)) return problems.push(`${name} is listed twice`);
    if (!CAL_ID.test(availability) || !CAL_ID.test(bookings)) {
      return problems.push(`${name} needs both an availability and a bookings calendar id`);
    }
    const does = parseDoes(e["does"]);
    const noFeeStarts = e["noFeeStarts"] === void 0 ? null : parseRanges(e["noFeeStarts"]);
    if (e["noFeeStarts"] !== void 0 && !noFeeStarts) problems.push(`${name}: noFeeStarts should look like "18:00-19:00" or "Tue-Sat 18:00-19:00"`);
    const also = (Array.isArray(e["alsoBusy"]) ? e["alsoBusy"] : [e["alsoBusy"] ?? ""]).map((x) => String(x ?? "").trim()).filter(Boolean);
    if (also.some((x) => !CAL_ID.test(x))) problems.push(`${name}: alsoBusy should be a calendar id, or a list of them`);
    seen.add(id);
    crew.push({
      id,
      name,
      does,
      availabilityCalendarId: availability,
      bookingsCalendarId: bookings,
      alsoBusyIds: also.filter((x) => CAL_ID.test(x)),
      owner: false,
      noFeeStarts,
      arrivalWindowMin: windowOf(e, name, problems)
    });
  });
  if (!ownerPlaced) crew.push(OWNER);
  return { crew, problems };
}
function windowOf(e, name, problems) {
  if (e["arrivalWindow"] === void 0) return ARRIVAL_WINDOW_MIN;
  const n = Number(e["arrivalWindow"]);
  if (Number.isInteger(n) && n >= 0 && n <= 120) return n;
  problems.push(`${name}: arrivalWindow should be minutes, 0 to 120`);
  return ARRIVAL_WINDOW_MIN;
}
function parseDoes(raw) {
  const list = (Array.isArray(raw) ? raw : [raw ?? "all"]).map((w) => String(w ?? "").trim().toLowerCase()).filter(Boolean);
  return !list.length || list.includes("all") ? ["*"] : [...new Set(list)];
}
function busyCalendars(d) {
  return [d.bookingsCalendarId, ...d.alsoBusyIds].filter(Boolean);
}
var OWNER_WORK = ["restoration", "correction"];
function canDo(d, needs) {
  if (d.owner) return true;
  return needs.every((n) => d.does.includes(n) || d.does.includes("*") && !OWNER_WORK.includes(n));
}

// lib/google/publicCalendar.ts
var API = "https://www.googleapis.com/calendar/v3/calendars";
var AVAILABILITY_PREFIX = "OPEN";
var BEST_PREFIX = "BEST";
var BLOCK_PREFIX = "DNS";
var DAY_OFF = /\b(?:not (?:working|available)|unavailable|(?:day|days|time) off|off work|out of (?:town|office|the office)|no (?:work|jobs|bookings))\b|^(?:off|closed|vacation|pto)(?: today| all day)?$/i;
function blocksAlways(summary) {
  return titleIs(summary, BLOCK_PREFIX) || DAY_OFF.test(summary.trim());
}
function eventTime(s) {
  const d = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
  return d ? zonedToUtc(Number(d[1]), Number(d[2]), Number(d[3]), 0, 0, 0, "America/New_York") : new Date(s).getTime();
}
function titleIs(summary, word) {
  return new RegExp("^" + word + "\\b", "i").test(summary.trim());
}
function parsePriority(description) {
  const m = /priority\s*[:=]?\s*(\d+)/i.exec(String(description ?? ""));
  return m ? Number(m[1]) : null;
}
function calendarIds(cfg) {
  const busyOnly = new Set(busyOnlyIds(cfg));
  const all = [cfg.calendarId ?? "", ...cfg.extraCalendarIds ?? []].map((s) => String(s ?? "").trim()).filter((id) => id && !busyOnly.has(id));
  return all.filter((id, i) => all.indexOf(id) === i);
}
function busyOnlyIds(cfg) {
  const all = (cfg.busyOnlyIds ?? []).map((s) => String(s ?? "").trim()).filter(Boolean);
  return all.filter((id, i) => all.indexOf(id) === i);
}
async function fetchBusyOnly(apiKey, ids, fromMs, toMs) {
  if (!ids.length) return [];
  const res = await fetch(`https://www.googleapis.com/calendar/v3/freeBusy?key=${encodeURIComponent(apiKey)}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    cache: "no-store",
    body: JSON.stringify({
      timeMin: new Date(fromMs).toISOString(),
      timeMax: new Date(toMs).toISOString(),
      items: ids.map((id) => ({ id }))
    })
  });
  if (!res.ok) throw new Error(`Google free/busy ${res.status}: ${await res.text()}`);
  const json = await res.json();
  const out = [];
  for (const id of ids) {
    const c2 = json.calendars?.[id];
    if (!c2 || c2.errors && c2.errors.length) throw new Error(`Google free/busy: ${id} unreadable`);
    for (const b of c2.busy ?? []) {
      out.push({ summary: "Busy", start: Date.parse(b.start), end: Date.parse(b.end), allDay: false, transparent: false });
    }
  }
  return out;
}
function openFeeBp(summary) {
  const m = /^OPEN\b\s*\(?\s*\+?\s*(\d{1,3}(?:\.\d{1,2})?)\s*%/i.exec(summary.trim());
  return m ? Math.round(Number(m[1]) * 100) : 0;
}
function blockFeeAt(win, startMs) {
  const hits = (win?.fees ?? []).filter((f) => startMs >= f.start && startMs < f.end);
  return hits.length ? Math.max(...hits.map((f) => f.bp)) : null;
}
async function readCalendars(cfg, fromMs, toMs) {
  const ids = calendarIds(cfg);
  if (ids.length <= 1) return fetchOne(cfg.apiKey, ids[0] ?? "", fromMs, toMs);
  const settled = await Promise.all(ids.map((id) => fetchOne(cfg.apiKey, id, fromMs, toMs)));
  const ranks = settled.map((r) => r.priority).filter((n) => n !== null);
  return { events: settled.flatMap((r) => r.events), priority: ranks.length ? Math.min(...ranks) : null };
}
async function fetchOne(apiKey, calendarId, fromMs, toMs) {
  const cfg = { calendarId, apiKey };
  const base = `${API}/${encodeURIComponent(cfg.calendarId)}/events?key=${encodeURIComponent(cfg.apiKey)}&timeMin=${new Date(fromMs).toISOString()}&timeMax=${new Date(toMs).toISOString()}&singleEvents=true&orderBy=startTime&maxResults=2500`;
  const items = [];
  let description;
  let pageToken = "";
  for (let page = 0; page < 20; page++) {
    const res = await fetch(base + (pageToken ? `&pageToken=${encodeURIComponent(pageToken)}` : ""), { cache: "no-store" });
    if (!res.ok) {
      throw new Error(`Google Calendar ${res.status}: ${await res.text()}`);
    }
    const json = await res.json();
    items.push(...json.items ?? []);
    description ??= json.description;
    pageToken = json.nextPageToken ?? "";
    if (!pageToken) break;
  }
  if (pageToken) throw new Error(`Google Calendar: ${calendarId} has more than 20 pages in this range`);
  const events = items.map((e) => {
    const s = e.start?.dateTime ?? e.start?.date;
    const t = e.end?.dateTime ?? e.end?.date;
    if (!s || !t) return null;
    return {
      summary: (e.summary ?? "").trim(),
      start: eventTime(s),
      end: eventTime(t),
      allDay: Boolean(e.start?.date && !e.start?.dateTime),
      // "Free" events are things like reminders that should not block work.
      transparent: e.transparency === "transparent"
    };
  }).filter((e) => e !== null);
  return { events, priority: parsePriority(description) };
}
var DEFAULT_HOURS = {
  /**
   * Wider than the bookable window on purpose, at BOTH ends.
   *
   * Customers may start as early as 6am, which means leaving before 6am, so
   * the block has to open earlier than the earliest start. It closes at 1am
   * because a service finishing at midnight still needs the drive home, and
   * the whole commitment has to fit inside one availability block. An hour
   * covers any return leg the fee ladder would realistically produce.
   *
   * What a customer can actually pick is bounded separately by
   * DEFAULT_BOOKING_WINDOW in ../availability/slots.ts, which is the thing to
   * change if the bookable hours move.
   */
  openMin: 5 * 60,
  closeMin: 25 * 60,
  days: [0, 1, 2, 3, 4, 5, 6],
  timeZone: "America/New_York"
};
function resolveWindow(events, fromMs, toMs) {
  const isBest = (e) => titleIs(e.summary, BEST_PREFIX);
  const best = [...new Set(events.filter((e) => isBest(e) && !e.allDay && e.start >= fromMs && e.start < toMs).map((e) => e.start))].sort((a, b) => a - b);
  const usable = events.filter((e) => (!e.transparent || blocksAlways(e.summary)) && !isBest(e));
  const openEvents = events.filter(
    (e) => !isBest(e) && titleIs(e.summary, AVAILABILITY_PREFIX)
  );
  if (openEvents.length > 0) {
    const jobs = usable.filter((e) => !openEvents.includes(e));
    return {
      mode: "whitelist",
      open: openEvents.map((e) => ({ start: e.start, end: e.end })),
      busy: jobs.map((e) => ({ start: e.start, end: e.end })),
      events,
      best,
      fees: openEvents.map((e) => ({ start: e.start, end: e.end, bp: openFeeBp(e.summary) }))
    };
  }
  return {
    mode: "noOpen",
    open: [],
    busy: usable.map((e) => ({ start: e.start, end: e.end })),
    events,
    best
  };
}
async function loadWindow(cfg, fromMs, toMs) {
  const [read, busy] = await Promise.all([
    calendarIds(cfg).length ? readCalendars(cfg, fromMs, toMs) : Promise.resolve({ events: [], priority: null }),
    fetchBusyOnly(cfg.apiKey, busyOnlyIds(cfg), fromMs, toMs)
  ]);
  return { ...resolveWindow(read.events.concat(busy), fromMs, toMs), priority: read.priority };
}

// ../config/gift-cards.json
var gift_cards_default = {
  _read_me: [
    "The gift card page (gift-cards.html) and its links. The build writes every amount, date and 'Covers ...' line from this file and the catalog: never type one into a page.",
    'mode "sale": the holiday discount runs (sale.percentOff off every card, through sale.ends). mode "regular": cards sell at their value, no sale wording. mode "off": no page and no links anywhere; the site is exactly as it was before gift cards.',
    "sale.starts and sale.ends are Cincinnati dates (YYYY-MM-DD). The page says 'through' the end date; the checkout refuses the discount outside them. sale.next (optional): next year's dates. Once this sale has ended, the page says it's over, that cards are full price, and when the next sale runs, until that day comes. Wording only: next year, copy them into starts and ends.",
    "tiers: up to 4 card values in whole dollars, smallest first. featured: true on one of them makes it the highlighted card (none, Elijah November 23: 'a little salesy'). Any other amount, to the cent, is bought from the calculator, between custom.min and custom.max.",
    "checkout.enabled: true sends the buy buttons to Stripe (netlify/functions/gift-checkout.mjs). It needs STRIPE_SECRET_KEY, STRIPE_WEBHOOK_SECRET and GIFT_CODE_SECRET in Netlify; without them the checkout refuses and takes nothing. false shows the buttons disabled. A production build fails while mode is not off and checkout is off. Once a card has been sold, leave it true: it keeps the gift card terms and the privacy policy's Stripe entry on the site while cards are out.",
    "refundDays: an unused card can be refunded (what was paid) within this many days of buying it. The terms say it from here.",
    "scheduleDays: how far ahead a buyer can pick the day the card is emailed to the person it's for.",
    "sendWindowHours: for how many hours after buying the card's page offers 'Send it to someone' (netlify/functions/gift-send.mjs). The card is emailed to one person, once: after that, or after this window, it can only be printed or shared by link, and Elijah can resend it from /gift-admin. A short window means a card link forwarded weeks later can't be used to email it to someone else.",
    "expiryYears: a card is good for this many years from the day it's bought, and the date is printed on it. Federal law (the CARD Act) sets 5 years as the shortest; the build refuses less. A card keeps the date it was sold with.",
    "checkout.methods: how a buyer can pay on Stripe's page. Allowed: card (includes Apple Pay and Google Pay), link, amazon_pay; each must also be switched on in the Stripe dashboard. If Stripe refuses one, the checkout falls back to card and link so a sale is never lost. Not allowed, by the providers' own rules for gift cards: Afterpay, Cash App Pay, Klarna; PayPal through Stripe is Europe only. Affirm is allowed by its rules but Elijah chose to skip it (November 24).",
    "A mistake in this file fails the build."
  ],
  mode: "sale",
  sale: { percentOff: 20, starts: "2026-11-23", ends: "2026-12-25", next: { starts: "2027-11-27", ends: "2027-12-25" } },
  tiers: [
    { value: 50 },
    { value: 100 },
    { value: 150 },
    { value: 250 }
  ],
  custom: { min: 25, max: 500 },
  refundDays: 30,
  scheduleDays: 60,
  sendWindowHours: 72,
  expiryYears: 5,
  checkout: { enabled: true, methods: ["card", "link", "amazon_pay"] }
};

// ../config/season.json
var season_default = {
  _read_me: [
    'THE EXTERIOR SWITCH, for the whole site and the booking form (Elijah, December 22: exterior "should not show until it is warm enough in spring").',
    `showExterior false: no exterior packages, extras, tabs, prices, inside-and-out offer or buttons on any page or in the booking form, and pages in config/services with "season": "exterior" (exterior detailing) aren't built at all, previews included.`,
    "showExterior true: all of it comes back. Nothing switches it by date.",
    "Between <!-- EXTERIOR:START --> and <!-- EXTERIOR:END --> in a page: left out of the built site while it is false.",
    "It hides, it doesn't ban: the server still takes an exterior booking (a tab opened earlier), and the weather rules still decide when one can happen.",
    "Paint correction, scratches and coatings are separate: they show nowhere while the catalog marks them comingSoon or unavailable, whatever this says.",
    "Glass water spots are not exterior here: we take those all year.",
    "Headlights are an interior add-on all year (Elijah, December 22)."
  ],
  showExterior: false
};

// lib/catalog/offered.ts
if (typeof season_default.showExterior !== "boolean") throw new Error("config/season.json: showExterior must be true or false");
var SHOW_EXTERIOR = season_default.showExterior;
function isOffered(item, exterior = SHOW_EXTERIOR) {
  if ("category" in item) return !item.comingSoon && (exterior || item.category !== "exterior");
  return isSelectable(item) && (exterior || item.scope !== "exterior");
}
function offeredPackages(category, exterior = SHOW_EXTERIOR) {
  return packagesFor(category).filter((p) => isOffered(p, exterior));
}
function offeredAddons(scope, exterior = SHOW_EXTERIOR) {
  const also = ADDONS.filter((a) => a.alsoOn === scope);
  return [...addonsFor(scope), ...also].filter((a) => isOffered(a, exterior));
}

// lib/catalog/giftCards.ts
var SIZE_WORDS = {
  small: "car",
  medium: "SUV or truck",
  large: "3-row SUV or van"
};
function maxTaxRateBp(table = SEED_TAX_TABLE) {
  return Math.max(...table.rates.map((r) => r.rateBp));
}
function withTax(cents, rateBp) {
  return cents + Math.round(cents * rateBp / 1e4);
}
function coverTable(rateBp = maxTaxRateBp()) {
  return SEED_CATALOG.packages.filter((p) => !p.requiresPriorDetail && isOffered(p) && p.priceCents > 0).map((p) => ({
    id: p.id,
    name: p.name,
    cents: Object.fromEntries(VEHICLE_SIZES.map((s) => [s.id, withTax(p.priceCents + s.upchargeCents, rateBp)]))
  }));
}
function salePriceCents(valueCents, cfg) {
  if (cfg.mode !== "sale") return valueCents;
  return Math.round(valueCents * (100 - cfg.sale.percentOff) / 100);
}
function coverage(valueCents, sizeId, rows = coverTable()) {
  const priced = rows.map((r) => ({ name: r.name, cents: r.cents[sizeId] ?? Infinity }));
  const covered2 = priced.filter((r) => r.cents <= valueCents).sort((a, b) => b.cents - a.cents);
  const above = priced.filter((r) => r.cents > valueCents && Number.isFinite(r.cents)).sort((a, b) => a.cents - b.cents)[0];
  return { covered: covered2, next: above ? { name: above.name, shortCents: above.cents - valueCents } : null };
}
var CHECKOUT_METHODS = ["card", "link", "amazon_pay"];
var MIN_EXPIRY_YEARS = 5;
function expiresOn(issued, years) {
  const [y, m, d] = issued.split("-").map(Number);
  const t = new Date(Date.UTC(y + years, m - 1, d));
  return t.toISOString().slice(0, 10);
}
function giftCardProblems(cfg) {
  const out = [];
  const day = /^\d{4}-\d{2}-\d{2}$/;
  if (!["sale", "regular", "off"].includes(cfg.mode)) out.push(`mode must be sale, regular or off, not "${cfg.mode}"`);
  const pct = cfg.sale?.percentOff;
  if (!Number.isInteger(pct) || pct < 1 || pct > 50) out.push("sale.percentOff must be a whole number from 1 to 50");
  if (!day.test(cfg.sale?.starts ?? "") || !day.test(cfg.sale?.ends ?? "")) out.push("sale.starts and sale.ends must be YYYY-MM-DD (Cincinnati dates)");
  else if (cfg.sale.starts > cfg.sale.ends) out.push("sale.starts is after sale.ends");
  else if (cfg.sale.next !== void 0) {
    const n = cfg.sale.next;
    if (!day.test(n?.starts ?? "") || !day.test(n?.ends ?? "")) out.push("sale.next.starts and sale.next.ends must be YYYY-MM-DD");
    else if (n.starts <= cfg.sale.ends || n.starts > n.ends) out.push("sale.next must come after the sale and start before it ends");
  }
  const values = (cfg.tiers ?? []).map((t) => t.value);
  if (values.length < 1 || values.length > 4) out.push("tiers: 1 to 4 cards");
  values.forEach((v, i) => {
    if (!Number.isInteger(v) || v < 5 || v > 2e3) out.push(`tiers[${i}].value must be whole dollars, 5 to 2000`);
    if (i && v <= values[i - 1]) out.push("tiers must go up in value");
  });
  if ((cfg.tiers ?? []).filter((t) => t.featured).length > 1) out.push("at most one featured tier");
  const { min, max } = cfg.custom ?? {};
  if (!Number.isInteger(min) || !Number.isInteger(max) || min < 5 || min >= max) out.push("custom.min and custom.max must be whole dollars, min below max");
  if (typeof cfg.checkout?.enabled !== "boolean") out.push("checkout.enabled must be true or false");
  const methods = cfg.checkout?.methods;
  if (!Array.isArray(methods) || !methods.includes("card") || methods.some((m) => !CHECKOUT_METHODS.includes(m)) || new Set(methods).size !== methods.length) {
    out.push(`checkout.methods must include "card" and only these: ${CHECKOUT_METHODS.join(", ")}`);
  }
  if (!Number.isInteger(cfg.expiryYears) || cfg.expiryYears < MIN_EXPIRY_YEARS || cfg.expiryYears > 50) out.push(`expiryYears must be a whole number of years, at least ${MIN_EXPIRY_YEARS} (federal law)`);
  if (!Number.isInteger(cfg.refundDays) || cfg.refundDays < 0 || cfg.refundDays > 365) out.push("refundDays must be a whole number of days, 0 to 365");
  if (!Number.isInteger(cfg.scheduleDays) || cfg.scheduleDays < 1 || cfg.scheduleDays > 365) out.push("scheduleDays must be a whole number of days, 1 to 365");
  if (!Number.isInteger(cfg.sendWindowHours) || cfg.sendWindowHours < 1 || cfg.sendWindowHours > 24 * 30) out.push("sendWindowHours must be a whole number of hours, 1 to 720");
  return out;
}
var GIFT_CARDS = gift_cards_default;
function cincinnatiDay(nowMs) {
  const { y, mo, d } = localParts(nowMs, "America/New_York");
  return `${y}-${String(mo).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
}
function saleOn(cfg, nowMs) {
  if (cfg.mode !== "sale") return false;
  const day = cincinnatiDay(nowMs);
  return day >= cfg.sale.starts && day <= cfg.sale.ends;
}
function saleEndedNext(cfg, nowMs) {
  if (cfg.mode !== "sale" || !cfg.sale.next) return false;
  const day = cincinnatiDay(nowMs);
  return day > cfg.sale.ends && day < cfg.sale.next.starts;
}
function dollarsToCents(v) {
  if (typeof v !== "number" || !Number.isFinite(v)) return null;
  const c2 = Math.round(v * 100);
  return Math.abs(v * 100 - c2) < 1e-6 ? c2 : null;
}
function giftOffer(value, nowMs, cfg = GIFT_CARDS) {
  if (cfg.mode === "off") return { ok: false, error: "off" };
  const valueCents = dollarsToCents(value);
  const tier = cfg.tiers.some((t) => t.value * 100 === valueCents);
  if (valueCents === null || !tier && (valueCents < cfg.custom.min * 100 || valueCents > cfg.custom.max * 100)) return { ok: false, error: "bad_amount" };
  const percentOff = saleOn(cfg, nowMs) ? cfg.sale.percentOff : 0;
  return { ok: true, valueCents, payCents: Math.round(valueCents * (100 - percentOff) / 100), percentOff };
}

// ../config/signin.json
var signin_default = {
  _read_me: [
    "Customer sign-in and 'Remember my details on this device' (docs/CUSTOMER-SIGNIN.md).",
    "enabled: false means no page, no links, no tick box, and the functions answer 404. true also needs SIGNIN_SECRET in Netlify (32 or more characters) and a new privacy policy date (docs/CUSTOMER-SIGNIN.md, Turning it on).",
    "linkMinutes: how long an emailed link works. sessionDays: how long someone stays signed in. pastMonths: how far back past bookings show. rememberDays: how long a device keeps someone's details after their last booking.",
    "perEmailPerDay, perIpPerDay, perDay: sign-in links asked for per address, per connection, and on the whole site.",
    "A mistake in this file fails the build."
  ],
  enabled: false,
  linkMinutes: 15,
  sessionDays: 30,
  pastMonths: 24,
  rememberDays: 180,
  perEmailPerDay: 5,
  perIpPerDay: 15,
  perDay: 200
};

// lib/site/capabilities.ts
var DRAFT_KEEP_DAYS = 14;
var CAPABILITIES = [
  {
    id: "cardOnFile",
    what: "Taking a card at booking and charging it when the work is done",
    /*
     * OFF. There is no way to take a card at all right now.
     *
     * Stripe was the only thing that could hold one, and the pay path it
     * gave us did not complete reliably, so it is muted. A booking screen
     * that asks for a card it cannot store, against an authorization it
     * cannot act on, is worse than one that never mentions a card: it is a
     * promise made to a customer that the site cannot keep.
     *
     * There is no cancellation fee either (owner, December 22), so there is
     * nothing a held card would be for. The wording this switch turns on
     * still describes that fee: rewrite it before switching this on.
     *
     * Everything moves with this switch: the card field, the authorization
     * checkbox, Stripe named in the privacy policy's processor list, and the
     * sentences in the terms about taking a card.
     */
    live: false,
    blockedBy: "No way to store a card while Stripe is muted, and since December 22 there is no late cancellation fee to hold one for: its wording needs rewriting first"
  },
  {
    /*
     * SEPARATE FROM cardOnFile ON PURPOSE.
     *
     * Taking a card to hold against a late cancellation and taking the whole
     * price up front are different promises, they fail differently, and one
     * of them was failing. On mobile the Payment Element sometimes never
     * mounted, and the funnel recorded the booking as PAID IN FULL anyway:
     * Elijah would have arrived at a job expecting nothing and the customer
     * would have expected to owe nothing. On desktop some payment methods in
     * the element did not complete.
     *
     * So prepay is off and the card on file stays. Nothing is charged before
     * the work is done; the whole price is paid on site afterwards.
     *
     * Turning this back on: the guard in submit() refuses to record a
     * pay-in-full booking with no confirmed payment, so the failure mode that
     * caused this cannot silently return. Test the mobile mount first.
     */
    id: "payInFull",
    what: `Paying the whole detail online at booking, for ${DEFAULT_RULES.payInFullDiscountBp / 100}% off`,
    live: false,
    blockedBy: "The Stripe pay-now path does not complete reliably on mobile"
  },
  {
    id: "digitalWallets",
    what: "Apple Pay, Google Pay, PayPal and Venmo at checkout",
    live: false,
    blockedBy: "Stripe and PayPal accounts"
  },
  {
    /*
     * The first choice on the same page (docs/DETAILER-APP.md): Stripe's own
     * payment page, with cards, Apple Pay and Google Pay. Needs only
     * STRIPE_SECRET_KEY, the one gift cards already use.
     */
    id: "onsiteStripe",
    what: "Card, Apple Pay and Google Pay on the customer's phone, from the team app",
    live: true
  },
  {
    /*
     * On the job, never on the booking page: the team app shows a code and the
     * customer pays on /pay (docs/DETAILER-APP.md). It also needs the PayPal
     * settings in Netlify, and does nothing without them.
     */
    id: "onsitePaypal",
    what: "PayPal and Venmo on the customer's phone, from the team app",
    live: true
  },
  {
    id: "liveCalendar",
    what: "Reading real availability, so a chosen time is genuinely open",
    // Live with the key in js/config.js. Moves WITH it: the browser now
    // fetches the availability calendar directly, so Google Calendar has to
    // appear in the privacy policy's list of who sees what, and the funnel
    // stops calling its own time slots standard guesses.
    live: true,
    blockedBy: "Google Calendar API key and a public availability calendar"
  },
  {
    id: "measuredTravel",
    what: "Measuring the real drive at the appointment time, traffic included",
    // Live and verified against production: /api/travel answered
    // source "routes", 10 minutes, 5 miles. The customer's address now
    // leaves our server for Google's, which is precisely the kind of thing
    // the privacy policy exists to state, so this moves with the key.
    live: true,
    blockedBy: "Google Routes API key and SHOP_ORIGIN_ADDRESS"
  },
  {
    // Split from a single "automatedMessages" switch, because the two halves
    // are not remotely the same job. Resend is a signup and one DNS record.
    // A2P 10DLC registration is days to weeks of carrier review, and until it
    // clears, business texts are SILENTLY FILTERED: they look sent and never
    // arrive. Tying email to that would hold back a working feature for
    // weeks for no reason.
    id: "automatedEmail",
    what: "Automatic confirmation emails",
    /*
     * Live, and verified: POST /api/send-confirmation returned
     * {sent:true, owner:true} from production, and the domain is verified so
     * bookings@513autoclean.com is the sender. Resend now handles customer
     * data, so the privacy policy has to name it, and the terms stop saying
     * a booking is confirmed by hand.
     */
    live: true,
    blockedBy: "Resend account and one DNS record"
  },
  {
    id: "automatedTexts",
    what: "Automatic confirmation, reminder and on-the-way texts",
    live: false,
    blockedBy: "Twilio A2P 10DLC registration, which takes days to weeks"
  },
  {
    id: "bookingLink",
    what: "A customer link for moving a time or changing services without calling",
    live: false,
    blockedBy: "Neon Postgres, so there is a stored booking to point at"
  },
  {
    id: "placesAutocomplete",
    what: "Address suggestions as the customer types, from Google Places",
    // Live with googlePlacesApiKey. What the customer types into the address
    // box now goes to Google as they type it, which is exactly the sort of
    // thing a privacy policy exists to say out loud.
    live: true,
    blockedBy: "Google browser key in js/config.js"
  },
  {
    /*
     * NETLIFY REAL USER MONITORING, on.
     *
     * Netlify injects a small script before </body> on the production site.
     * It times how long the page takes to become visible and usable for the
     * person actually loading it, and sends those timings back to Netlify,
     * where they are aggregated across visitors. It sets no cookie, and an
     * ad blocker does not stop it, because it is served from our own origin
     * rather than from a tracker's.
     *
     * IT IS STILL A SCRIPT THAT WATCHES A VISITOR AND REPORTS TO A THIRD
     * PARTY, so it goes through the same switch as everything else. Three
     * sentences in the privacy policy said this site "runs no analytics" and
     * promised to ask before adding any. All three flip with this.
     *
     * Turning it off: switch it off in the Netlify UI under Analytics and
     * metrics, flip this to false, and rebuild. The policy stops describing
     * something that is not happening.
     */
    id: "performanceMonitoring",
    what: "Netlify Real User Monitoring, which times page loads for real visitors",
    live: true
  },
  {
    /*
     * GA4 AND MICROSOFT CLARITY, behind a consent banner (js/analytics.js).
     *
     * Live because the code ships now. Neither loads until a visitor presses
     * Accept, and with no ids in js/config.js the banner never even shows, so
     * the policy's "we ask first" is true either way. Ads storage and Google
     * Signals are off, which is what lets the banner say "never used for
     * advertising". Linking Google Ads changes that sentence first.
     */
    id: "siteAnalytics",
    what: "Google Analytics and Microsoft Clarity, loaded only after the visitor accepts",
    live: true,
    blockedBy: "GA4_MEASUREMENT_ID and CLARITY_PROJECT_ID in Netlify"
  },
  {
    /*
     * THE META PIXEL, behind the same banner (js/analytics.js). It is for
     * advertising, so the policy and the banner say so while this is on. The
     * id is set on production builds only (web/scripts/render-config.mjs).
     */
    id: "adPixel",
    what: "Meta Pixel for Facebook and Instagram ads, loaded only after the visitor accepts",
    live: true
  },
  {
    id: "botCheck",
    what: "Cloudflare Turnstile in front of the payment step",
    live: false,
    blockedBy: "TURNSTILE_SECRET_KEY in Netlify and turnstileSiteKey in js/config.js"
  },
  {
    id: "weatherCheck",
    what: "Checking the forecast at the detail's location before offering weather-affected times and offers",
    // Live: the booking form asks the National Weather Service for the
    // forecast at the approximate location of the detail (address pick or
    // ZIP centre, rounded to two decimals, about a kilometre). The privacy
    // policy names it while this is on, and the form fetches nothing while
    // it is off, so the two cannot drift.
    live: true,
    blockedBy: "nothing: api.weather.gov is free and needs no key"
  },
  {
    id: "checkoutFollowUp",
    what: "Following up once on a booking left unfinished at checkout",
    // Live (owner, November 10, round 15: "capture now, send via GHL later"):
    // someone who types their name and a phone number or email at the top of
    // the checkout and leaves without booking is sent to the owner by email
    // (netlify/functions/cart-capture.mjs), so they can be followed up once.
    // The privacy policy says so while this is on, and the form sends
    // nothing while it is off.
    live: true,
    blockedBy: "nothing: it uses the booking email service"
  },
  {
    id: "giftCardSales",
    what: "Gift cards sold online, paid on Stripe's own page",
    // Follows config/gift-cards.json checkout.enabled, NOT mode: the terms'
    // gift card rules (how long a card lasts, refunds) and the privacy policy's
    // Stripe entry must stay while any card sold online is out, even after
    // the page is switched off (validation pass 1). Leave checkout.enabled
    // true once a card has been sold.
    live: GIFT_CARDS.checkout.enabled,
    blockedBy: "config/gift-cards.json checkout.enabled false"
  },
  {
    id: "customerSignIn",
    what: "Signing in by an emailed link to see your bookings, and remembering details on a device",
    // Follows config/signin.json, so the page, the tick box and the privacy
    // policy switch together (docs/CUSTOMER-SIGNIN.md).
    live: signin_default.enabled,
    blockedBy: "config/signin.json enabled false, and SIGNIN_SECRET in Netlify"
  }
];
var PROCESSORS = [
  { name: "Netlify", does: "hosts the website and runs the code behind the booking form. Keeps standard server logs, including IP addresses." },
  { name: "Web3Forms", does: "delivers your question or booking request to our email inbox." },
  { name: "Google (Gmail and Fonts)", does: "is where our email lives, so anything you send us is stored there, and serves the typefaces on this site, which means Google receives your IP address when a page loads." },
  { name: "OpenStreetMap", does: "provides the service area map tiles and looks up places you type into the map search. Your IP address and that search text go to OpenStreetMap." },
  { name: "cdnjs (Cloudflare)", does: "serves the map library, so Cloudflare receives your IP address when the map loads." },
  { name: "Google Places", does: "suggests addresses as you type in the booking form. What you type in that box goes to Google.", capability: "placesAutocomplete" },
  { name: "Google Maps (Routes)", does: "measures the drive to your address so we can price travel. This happens from our server, with your address, not from your browser.", capability: "measuredTravel" },
  // Bookings are written to it too (send-confirmation.mjs, _gcal.mjs), on a
  // calendar shared as free/busy only, so the public sees busy times and
  // never a booking's details (session audit, November 11). JobsSync copies a
  // line per job into Elijah's job records sheet (tools/jobs-sync): the title,
  // which starts with the customer's name, the service, ZIP and price. The
  // calendars and that sheet are shared with the agency below (November 26).
  { name: "Google Calendar", does: "holds our availability and our schedule. When you book, the job goes onto our booking calendar with your name, phone, email, address and notes, so we know where to be, and into our job records (Google Sheets). Only we and the providers on this list can see them; anyone else sees only that the time is taken. Your browser reads only our open times.", capability: "liveCalendar" },
  { name: "Stripe", does: "takes card payments and keeps your card on file. Card details go straight to Stripe over an encrypted connection; we never see or store the card number.", capability: "cardOnFile" },
  { name: "PayPal", does: "takes PayPal and Venmo payments.", capability: "digitalWallets" },
  { name: "Stripe (gift cards)", does: "takes payment for gift cards on its own secure page, and keeps the record of each card: its value, what is left on it, and the names, email address and message given for it. Card details go straight to Stripe; we never see or store the card number." + (GIFT_CARDS.checkout.methods.includes("amazon_pay") ? " If you pay with Amazon Pay, Amazon handles that payment under its own privacy notice." : "") + " The gift card emails are sent by Resend.", capability: "giftCardSales" },
  // Named generically on purpose (Emmett, November 14): the provider may change
  // (GoHighLevel's LeadConnector today), and the policy should not need a rewrite.
  { name: "Our text messaging provider", does: "delivers the text messages we send you. It receives your mobile number and each message, only to deliver it, and may not use them for anything else." },
  // Named generically for the same reason (Emmett, November 27): Imperion supplies
  // the GoHighLevel account, so one provider row covers both. They see 513 All Jobs, the bookings and
  // availability calendars and the job records sheet. The feed
  // (_ghl.mjs) also gives them the two consent answers, as tags: section 4's
  // opt-in sentence has no exception for that, so settle its wording before
  // GHL_FEED goes on (docs/GHL-SETUP.md).
  { name: "Our customer management provider", does: "keeps our customer list, and can see our booked jobs and job records: your contact details, your bookings, and whether you said yes to texts and offers. It uses them only to help us run bookings and follow up with you, and may not use them for anything else." },
  { name: "Resend", does: "sends our booking confirmation emails, and the emails we receive about bookings and unfinished checkouts." + (signin_default.enabled ? " It also sends sign-in links." : ""), capability: "automatedEmail" },
  // Named separately from the hosting row on purpose. "Netlify hosts the
  // website" does not tell a reader that a script is running in their
  // browser and reporting back, and that is the part worth knowing.
  { name: "Netlify Real User Monitoring", does: "measures how quickly pages load for real visitors. A small script times the page and sends those timings to Netlify. It uses no cookie and carries nothing that identifies you.", capability: "performanceMonitoring" },
  { name: "Google Analytics", does: "counts visits, the pages viewed, and how people found us, only if you accept analytics. It sets cookies to tell one visit from the next. We have turned off Google's advertising features for it.", capability: "siteAnalytics" },
  { name: "Microsoft Clarity", does: "records how pages are used, such as clicks, scrolling and where people leave, only if you accept analytics. It sets cookies to do so. What you type into forms is hidden from it, and we have told it not to use anything for advertising.", capability: "siteAnalytics" },
  { name: "Meta Pixel", does: "tells Meta, the company behind Facebook and Instagram, which pages were viewed and when a question or quote request was sent, a booking was made or a call button was tapped, only if you accept in the banner, so we can measure and improve our ads. We do not send it your name, phone number, email or address. It sets cookies, and Meta may connect the visit to your Facebook or Instagram account.", capability: "adPixel" },
  { name: "Neon", does: "stores bookings in our database so your booking link works.", capability: "bookingLink" },
  { name: "Cloudflare Turnstile", does: "checks that a booking is being made by a person, before payment. It may set a cookie to do so.", capability: "botCheck" },
  { name: "National Weather Service", does: "provides the forecast we check before offering times and offers for weather-affected work. Your browser sends it the approximate location of the detail, rounded to within about a kilometre, never your name, contact details or street address. Like any website, it receives your IP address.", capability: "weatherCheck" }
];
function liveProcessors() {
  return PROCESSORS.filter((p) => !p.capability || isLive(p.capability));
}
function isLive(id) {
  return CAPABILITIES.find((c2) => c2.id === id)?.live ?? false;
}
var IN_PERSON = "cash, check, card, tap to pay, Venmo, Apple Pay, Cash App or Zelle";
var GATED_COPY = [
  {
    id: "howToChange",
    capability: "bookingLink",
    live: 'Easiest way is your <strong>booking link</strong>, which is in the confirmation we sent when you booked. Open it and you can move the time, change what is included, or cancel, and it shows you what each one costs before you commit. Otherwise call or text <a href="tel:+15132792915">(513) 279-2915</a>.',
    notYet: 'Call or text <a href="tel:+15132792915">(513) 279-2915</a>, or reply to the confirmation we sent you. A text is fine and you do not need a reason.'
  },
  {
    id: "changeSelfService",
    capability: "bookingLink",
    live: "Your booking link works this out and shows you the number before you confirm anything.",
    notYet: "Ask us and we will work out the number for you before you agree to anything."
  },
  /*
   * The sentences in the terms that describe taking a card.
   *
   * They were hand written, ungated, and true only while a card was actually
   * being taken. Muting payment made every one of them a false statement in a
   * document a customer agrees to, which is a worse problem than the feature
   * being off. Now they move with the switch, like everything else.
   */
  {
    id: "whoCanBook",
    capability: "cardOnFile",
    live: "By booking, you confirm that you are at least 18, that you are the owner of the vehicle or have the owner's permission to have it detailed, and that the card you give us is yours to use.",
    notYet: "By booking, you confirm that you are at least 18, and that you are the owner of the vehicle or have the owner's permission to have it detailed."
  },
  {
    id: "cardAtBooking",
    capability: "cardOnFile",
    // No mention of paying in full: that is the payInFull switch's sentence,
    // in section 4, and it is off. This one is only about the card.
    live: 'We ask for a card when you book. <strong>Nothing is charged then.</strong> It is there so that a last-minute cancellation is not free for the person making it. See <a href="#cancellation">cancellation</a>.',
    notYet: "Nothing is charged when you book. You pay in full once the detail is finished."
  },
  {
    /*
     * The two paragraphs about paying up front. They were hand-written into
     * terms.html and so they kept saying a discount was available for
     * something the site had stopped offering. Anything whose truth depends
     * on a switch belongs here, where the switch is.
     */
    id: "prepay",
    capability: "payInFull",
    live: "<p>You can pay in full up front instead, which gets you a discount. That is always your choice and we will never ask for it.</p>\n    <p>If your booking is a request rather than a confirmed time, we do not offer pay in full at all. We are not going to sit on your money for a time nobody has agreed to yet.</p>",
    notYet: "<p>There is no way to pay up front at the moment, for a confirmed booking or a request. Whatever you book, the money changes hands once the work is done.</p>"
  },
  {
    id: "authorization",
    capability: "cardOnFile",
    live: `<p>When you book you give us a card and tick a box. That box authorizes <strong>one</strong> thing: if you cancel or move the booking late, we may charge the fee in section 5 to that card. <strong>It is not permission to charge you for the detail itself.</strong> We record the wording you agreed to and the version of these terms alongside your booking.</p>
    <p>The detail itself you pay for however you prefer: on the day by ${IN_PERSON}, or by asking us to put it on the card we already hold.</p>`,
    notYet: "<p>We do not take card details when you book, and nothing is charged before the work is done. We record the version of these terms you agreed to alongside your booking.</p>"
  },
  {
    id: "refunds",
    capability: "cardOnFile",
    live: "Refunds go back to the card you paid with, the same day. Your bank usually takes 5 to 10 working days to show it. We do not keep a processing fee out of it.",
    notYet: "There is nothing to refund, because nothing is taken before the work is done. If you have paid us and something needs putting right, we sort it out the same day by whichever method you paid."
  },
  {
    id: "paymentMethods",
    /*
     * Gated on PREPAY, not on the card on file.
     *
     * The card and the payment are different sentences. Whether a card is
     * held is section 6's business; this sentence is only about when money
     * moves, and while prepay is off the answer is always "after the work".
     * That reads correctly whether or not a card is being taken.
     */
    capability: "payInFull",
    live: `On the day you can pay by ${IN_PERSON}. You can also pay in full online when you book, or ask us to put it on the card we already have on file.`,
    notYet: `On the day you can pay by ${IN_PERSON}. Nothing is charged when you book. Ask us for anything not on that list and we will almost certainly be able to take it.`
  },
  {
    id: "travelBasis",
    capability: "measuredTravel",
    live: "After that we charge for the real drive out to you, measured at the time you picked with the traffic of that hour, rather than a flat call-out fee.",
    notYet: "After that we charge for the drive out to you rather than a flat call-out fee, worked out from your address and the time you picked."
  },
  {
    id: "confirmation",
    capability: "automatedEmail",
    live: "When you book online you pick the time that suits you and an email confirming it arrives straight away.",
    notYet: "When you book online you pick the time that suits you. We confirm it by hand, usually within a few hours, by text or email, so a booking is not final until you hear from us."
  },
  {
    id: "messages",
    capability: "automatedTexts",
    live: "We ask when you book whether we can text you about your detail. If you say yes we will confirm the booking, remind you beforehand and let you know when we are on the way.",
    notYet: (
      // Toll-free verification (November 14): the old line said "no automated
      // messaging behind it yet", which contradicts the program being
      // registered. This says what we text without promising automation the
      // booking form does not yet deliver (automatedTexts stays off there).
      "We ask when you book whether we can text you about your detail. If you say yes, we text you about your quote or appointment: to confirm it, to check anything we need to know, and with an ETA before we set off. Some of these texts may be sent automatically, and replying to any of them reaches a person."
    )
  }
];
function copyFor(id) {
  const row = GATED_COPY.find((c2) => c2.id === id);
  if (!row) throw new Error(`No gated copy for "${id}"`);
  return isLive(row.capability) ? row.live : row.notYet;
}

// lib/availability/multiDay.ts
var LONGEST_DAY = { startMin: 8 * 60, endMin: 24 * 60 };
var MAX_DOOR_TO_DOOR_MIN = 17 * 60;
var LONG_JOB_STARTS = [8 * 60, 10 * 60];
function dayCapacityMin(window = LONGEST_DAY, travelBeforeMin = 0, travelAfterMin = 0, maxDoorToDoor = MAX_DOOR_TO_DOOR_MIN) {
  const byClock = window.endMin - window.startMin;
  const byStamina = maxDoorToDoor - travelBeforeMin - travelAfterMin;
  return Math.max(0, Math.min(byClock, byStamina));
}
function fitsOneDay(serviceMinutes, window = LONGEST_DAY, travelBeforeMin = 0, travelAfterMin = 0) {
  return serviceMinutes <= dayCapacityMin(window, travelBeforeMin, travelAfterMin);
}
function splitEvenly(totalMinutes, days) {
  const base = Math.floor(totalMinutes / days);
  const extra = totalMinutes - base * days;
  return Array.from({ length: days }, (_, i) => base + (i < extra ? 1 : 0));
}
function toQuarter(min) {
  return Math.ceil(min / 15) * 15;
}
function planDays(req) {
  const window = req.window ?? LONGEST_DAY;
  const before = Math.max(0, req.travelBeforeMin ?? 0);
  const after = Math.max(0, req.travelAfterMin ?? 0);
  const maxDoorToDoor = req.maxDoorToDoorMin ?? MAX_DOOR_TO_DOOR_MIN;
  const maxDays = req.maxDays ?? 5;
  const service = Number.isFinite(req.serviceMinutes) ? Math.max(0, Math.round(req.serviceMinutes)) : 0;
  if (service <= 0) return { ok: false, reason: "Nothing to schedule." };
  const capacity = dayCapacityMin(window, before, after, maxDoorToDoor);
  if (capacity <= 0) {
    return { ok: false, reason: "The drive alone fills the day." };
  }
  const totalDays = Math.ceil(service / capacity);
  if (totalDays > maxDays) {
    return {
      ok: false,
      reason: `That is ${Math.round(service / 60)} hours of work, more than ${maxDays} days. Talk to us and we will plan it properly.`
    };
  }
  const raw = splitEvenly(service, totalDays);
  const perDay = raw.map(toQuarter);
  const starts = (req.preferredStartsMin ?? LONG_JOB_STARTS).filter((m) => m >= window.startMin).sort((a, b) => a - b);
  const days = [];
  for (let i = 0; i < totalDays; i++) {
    const workMin = perDay[i];
    const latestStart = window.endMin - workMin;
    if (latestStart < window.startMin) {
      return { ok: false, reason: "That day is longer than the working day allows." };
    }
    const start = starts.find((m) => m <= latestStart) ?? window.startMin;
    days.push({
      index: i,
      startMin: start,
      workMin,
      endMin: start + workMin,
      blockStartMin: start - before,
      blockEndMin: start + workMin + after
    });
  }
  const lengths = days.map((d) => d.workMin);
  const longestDoorToDoor = Math.max(...days.map((d) => d.blockEndMin - d.blockStartMin));
  return {
    ok: true,
    days,
    totalDays,
    serviceMinutes: service,
    balanced: Math.max(...lengths) - Math.min(...lengths) <= 30,
    longestDoorToDoorMin: longestDoorToDoor
  };
}
var OUTBOUND_BEFORE_DAY_MAX_MIN = 60;
var covered = (block, open) => mergeIntervals(open).some((o) => o.start <= block.start && o.end >= block.end);
var clashes = (block, busy) => busy.some((b) => b.start < block.end && b.end > block.start);
function findMultiDayStarts(req) {
  const tz = req.timeZone ?? "America/New_York";
  const limit = req.limit ?? 12;
  const out = [];
  let cursor = localDayStart(req.notBefore, tz);
  for (let guard = 0; guard < 400 && cursor <= req.notAfter && out.length < limit; guard++) {
    const nextDay = localTimeOnDay(cursor, 1, 0, tz);
    if (req.allowedWeekdays && req.plan.days.some((d) => !req.allowedWeekdays.includes(localWeekday(localTimeOnDay(cursor, d.index, 12 * 60, tz), tz)))) {
      cursor = nextDay;
      continue;
    }
    const blocks = [];
    const days = [];
    let fits = true;
    for (const day of req.plan.days) {
      const block = {
        start: localTimeOnDay(cursor, day.index, day.blockStartMin, tz),
        end: localTimeOnDay(cursor, day.index, day.blockEndMin, tz)
      };
      const outbound = day.startMin - day.blockStartMin;
      const work = {
        start: localTimeOnDay(cursor, day.index, day.startMin - (outbound > OUTBOUND_BEFORE_DAY_MAX_MIN ? outbound : 0), tz),
        end: localTimeOnDay(cursor, day.index, day.endMin, tz)
      };
      if (block.start < req.notBefore || !covered(work, req.openBlocks) || clashes(block, req.busy)) {
        fits = false;
        break;
      }
      blocks.push(block);
      days.push({
        startMs: localTimeOnDay(cursor, day.index, day.startMin, tz),
        endMs: localTimeOnDay(cursor, day.index, day.endMin, tz),
        workMin: day.workMin
      });
    }
    if (fits && days.length === req.plan.days.length) {
      out.push({ startMs: days[0].startMs, days, blocks });
    }
    cursor = nextDay;
  }
  return out;
}
function multiDayStillFits(req) {
  const tz = req.timeZone ?? "America/New_York";
  const day0 = localDayStart(req.startMs, tz);
  return findMultiDayStarts({ ...req, notBefore: day0, notAfter: day0 + 1, limit: 1 }).some((o) => Math.abs(o.startMs - req.startMs) < 6e4);
}
function multiDayEvents(req) {
  const tz = req.timeZone ?? "America/New_York";
  if (fitsOneDay(req.serviceMinutes, LONGEST_DAY, req.travelMin, req.travelMin)) return null;
  const plan = planDays({
    serviceMinutes: req.serviceMinutes,
    travelBeforeMin: req.travelMin,
    travelAfterMin: req.travelMin,
    ...req.preferredStartsMin ? { preferredStartsMin: req.preferredStartsMin } : {}
  });
  if (!plan.ok) return null;
  const day0 = localDayStart(req.slotMs, tz);
  return plan.days.map((d) => {
    const start = d.index === 0 ? req.slotMs : localTimeOnDay(day0, d.index, d.startMin, tz);
    return { startMs: start, endMs: start + d.workMin * 6e4 };
  });
}

// lib/availability/stillFree.ts
var ZONE2 = "America/New_York";
var DAY2 = 864e5;
function multiDayPlan(job) {
  if (fitsOneDay(job.serviceMin, LONGEST_DAY, job.driveMin, job.driveMin)) return null;
  const plan = planDays({
    serviceMinutes: job.serviceMin,
    travelBeforeMin: job.driveMin,
    travelAfterMin: job.driveMin,
    preferredStartsMin: job.correction ? CORRECTION_RULES.allowedStartsMin : LONG_JOB_STARTS
  });
  return plan.ok ? plan : void 0;
}
function checkRange(job) {
  const day0 = localDayStart(job.slotMs, ZONE2);
  const plan = multiDayPlan(job);
  if (plan === void 0) return null;
  return { from: day0 - DAY2, to: day0 + ((plan ? plan.totalDays : 1) + 1) * DAY2 };
}
function slotStillFree(job, win) {
  const range = checkRange(job);
  if (!range) return { free: true, lateMin: 0 };
  const plan = multiDayPlan(job);
  if (plan) {
    const free = multiDayStillFits({
      plan,
      startMs: job.slotMs,
      openBlocks: win.open,
      busy: win.busy,
      ...job.correction ? { allowedWeekdays: SCHEDULING.correctionWeekdays } : {}
    });
    return { free, lateMin: 0 };
  }
  const late = /* @__PURE__ */ new Map();
  const slots = freeStarts(job, win, range, late);
  const hit = slots.find((ms) => Math.abs(ms - job.slotMs) < 6e4);
  return { free: hit !== void 0, lateMin: hit !== void 0 ? late.get(hit) ?? 0 : 0 };
}
function freeStarts(job, win, range, late) {
  const buffer = travelBufferMin(job.driveMin);
  return computeSlots({
    ...late ? { lateBy: late } : {},
    openBlocks: win.open,
    busy: win.busy,
    serviceDurationMin: job.serviceMin,
    travelBeforeMin: buffer,
    travelAfterMin: buffer,
    granularityMin: 30,
    notBefore: range.from,
    notAfter: range.to,
    hasExterior: job.hasExterior,
    ignoreReturnAfterMin: IGNORE_RETURN_AFTER_MIN,
    ...job.driveMin <= 60 ? { ignoreOutboundBeforeMin: IGNORE_OUTBOUND_BEFORE_MIN } : {},
    ...job.arrivalWindowMin !== void 0 ? { arrivalWindowMin: job.arrivalWindowMin } : {},
    // Paint correction keeps its own starts and days, as the form offers them
    // (validation cycle 2, November 16: a hand-edited request got a Tuesday 3pm).
    ...job.correction ? {
      preferredStartsMin: { weekday: CORRECTION_RULES.allowedStartsMin, weekend: CORRECTION_RULES.allowedStartsMin },
      allowedWeekdays: SCHEDULING.correctionWeekdays
    } : {}
  });
}

// ../config/master-calendar.json
var master_calendar_default = {
  _about: "The copy of every booked job on the master calendar 513 All Jobs, for GoHighLevel (docs/MASTER-CALENDAR-SETUP.md). Off until ALL_JOBS_CALENDAR_ID is set in Netlify; the calendar id lives only there.",
  colors: {
    _about: "Google Calendar event colour ids by detailer name: 7 Peacock, 10 Basil, 8 Graphite, 9 Blueberry, 5 Banana, 6 Tangerine, 3 Grape, 4 Flamingo, 2 Sage, 1 Lavender, 11 Tomato.",
    Elijah: "7",
    Kris: "10"
  },
  defaultColor: "9",
  cancelledColor: "8",
  cancelMode: "mark",
  maxCancelsPerRun: 10,
  daysBack: 14,
  daysAhead: 120,
  writeTimeoutMs: 2500,
  runBudgetMs: 2e4
};

// lib/availability/masterCalendar.ts
var COLOR_ID = /^(?:[1-9]|1[01])$/;
function checkMasterCalendar(input) {
  const o = input ?? {};
  const bad = (field, what) => {
    throw new Error(`config/master-calendar.json: ${field}: ${what}`);
  };
  const whole = (field, min, max) => {
    const v = o[field];
    return typeof v === "number" && Number.isInteger(v) && v >= min && v <= max ? v : bad(field, `must be a whole number from ${min} to ${max}`);
  };
  const color = (field, v) => typeof v === "string" && COLOR_ID.test(v) ? v : bad(field, 'must be a Google event colour id, "1" to "11"');
  const colors = {};
  const rawColors = o["colors"];
  if (!rawColors || typeof rawColors !== "object" || Array.isArray(rawColors)) bad("colors", "must be an object of detailer name to colour id");
  for (const [name, v] of Object.entries(rawColors)) {
    if (name.startsWith("_")) continue;
    colors[name.trim().toLowerCase()] = color(`colors.${name}`, v);
  }
  const mode = o["cancelMode"];
  if (mode !== "mark" && mode !== "delete") bad("cancelMode", 'must be "mark" or "delete"');
  return {
    colors,
    defaultColor: color("defaultColor", o["defaultColor"]),
    cancelledColor: color("cancelledColor", o["cancelledColor"]),
    cancelMode: mode,
    maxCancelsPerRun: whole("maxCancelsPerRun", 0, 1e3),
    daysBack: whole("daysBack", 0, 366),
    daysAhead: whole("daysAhead", 1, 800),
    writeTimeoutMs: whole("writeTimeoutMs", 500, 1e4),
    runBudgetMs: whole("runBudgetMs", 1e3, 25e3)
  };
}
var MASTER_CALENDAR = checkMasterCalendar(master_calendar_default);
var JOBS_SYNC_SKIP_TITLE = /^(open|best|dns|busy|blocked?|unavailable|availability|hold|personal)\b/i;
var JOBS_SYNC_OFFICE = /505\s+Sandheger/i;
var JOBS_SYNC_DETAILER = /^(?:SHORT NOTICE[^:]*:\s*)?([A-Z][a-z]+):/;
function notAJob(e) {
  const title = String(e.summary ?? "");
  const loc = String(e.location ?? "");
  const desc = String(e.description ?? "");
  if (e.status === "cancelled") return "deleted";
  if (e.transparency === "transparent") return "free";
  if (JOBS_SYNC_SKIP_TITLE.test(title.trim())) return "title";
  if (JOBS_SYNC_OFFICE.test(loc) || JOBS_SYNC_OFFICE.test(desc)) return "office";
  if (!e.start?.dateTime && !/\$\d/.test(title + desc)) return "all-day";
  return "";
}
var isJob = (e) => notAJob(e) === "";
var CANCELLED_PREFIX = "CANCELLED: ";
var SHORT_NOTICE = /^(SHORT NOTICE[^:]*:\s*)/;
var titleDetailer = (title, fallback) => JOBS_SYNC_DETAILER.exec(String(title ?? "").trim())?.[1] || fallback;
function masterTitle(title, detailer) {
  const t = String(title ?? "").trim();
  if (JOBS_SYNC_DETAILER.test(t)) return t.slice(0, 250);
  const pre = SHORT_NOTICE.exec(t)?.[1] ?? "";
  const rest = t.slice(pre.length);
  return `${pre}${detailer}: ${rest || "Job"}`.slice(0, 250);
}
function masterDescription(h) {
  return [
    `Status: ${h.status}`,
    `Detailer: ${h.detailer}`,
    `Booking key: ${h.key}`,
    `Source calendar: ${h.source}`,
    "---",
    String(h.original ?? "")
  ].join("\n").slice(0, 8e3);
}
var colorFor = (detailer, s = MASTER_CALENDAR) => s.colors[String(detailer).trim().toLowerCase()] ?? s.defaultColor;
var sourceIdOf = (calendarId, eventId) => `${calendarId}|${eventId}`;
function splitSourceId(v) {
  const i = String(v ?? "").lastIndexOf("|");
  return i > 0 ? { calendarId: v.slice(0, i), eventId: v.slice(i + 1) } : null;
}
var keyOf = (e) => e.extendedProperties?.private?.["bookingKey"] || `manual:${e.id}`;
function masterCopy(i) {
  const s = i.settings ?? MASTER_CALENDAR;
  const o = i.original;
  const who = titleDetailer(o.summary ?? "", i.detailer);
  return {
    summary: masterTitle(o.summary ?? "", who),
    description: masterDescription({ status: "Booked", detailer: who, key: i.key, source: i.label, original: o.description ?? "" }),
    location: o.location ?? "",
    start: pickTime(o.start),
    end: pickTime(o.end),
    // As the original: a job is Busy, so GHL blocks its time.
    transparency: o.transparency === "transparent" ? "transparent" : "opaque",
    colorId: colorFor(who, s),
    extendedProperties: { private: { bookingKey: i.key, sourceId: sourceIdOf(i.calendarId, String(o.id ?? "")) } }
  };
}
function pickTime(t) {
  if (!t) return {};
  if (t.date) return { date: t.date };
  return { ...t.dateTime ? { dateTime: t.dateTime } : {}, ...t.timeZone ? { timeZone: t.timeZone } : {} };
}
function cancelledPatch(copy, s = MASTER_CALENDAR) {
  const summary = String(copy.summary ?? "");
  const desc = String(copy.description ?? "");
  return {
    summary: summary.startsWith(CANCELLED_PREFIX) ? summary : `${CANCELLED_PREFIX}${summary}`.slice(0, 250),
    description: /^Status: .*$/m.test(desc) ? desc.replace(/^Status: .*$/m, "Status: Cancelled") : `Status: Cancelled
${desc}`,
    transparency: "transparent",
    colorId: s.cancelledColor
  };
}
var isCancelledCopy = (e) => String(e.summary ?? "").startsWith(CANCELLED_PREFIX) && /^Status: Cancelled$/m.test(String(e.description ?? ""));
function copyPatch(have, want) {
  const kind = (t) => t?.date ? "date" : "dateTime";
  if (kind(have.start) !== kind(want.start) || kind(have.end) !== kind(want.end)) return null;
  return want;
}
var instant = (t) => t?.date ? `d:${t.date}` : t?.dateTime ? `t:${Date.parse(t.dateTime)}` : "";
function sameCopy(have, want) {
  const hp = have.extendedProperties?.private ?? {};
  const wp = want.extendedProperties?.private ?? {};
  return (have.summary ?? "") === (want.summary ?? "") && (have.description ?? "") === (want.description ?? "") && (have.location ?? "") === (want.location ?? "") && instant(have.start) === instant(want.start) && instant(have.end) === instant(want.end) && (have.transparency || "opaque") === (want.transparency || "opaque") && (have.colorId ?? "") === (want.colorId ?? "") && hp["bookingKey"] === wp["bookingKey"] && hp["sourceId"] === wp["sourceId"];
}
function keyHolder(originals, copy) {
  const follows = splitSourceId(copy?.extendedProperties?.private?.["sourceId"])?.eventId;
  const same = originals.find((e) => follows && e.id === follows);
  if (same) return same;
  const made = (e) => {
    const t = Date.parse(String(e.created ?? ""));
    return Number.isFinite(t) ? t : Infinity;
  };
  return [...originals].sort((a, b) => made(a) - made(b) || String(a.id).localeCompare(String(b.id)))[0];
}
function planMirror(sources, master, s = MASTER_CALENDAR, idFor) {
  const plan = { creates: [], updates: [], missing: [], foreign: [], duplicates: [], skipped: 0 };
  const copies = /* @__PURE__ */ new Map();
  for (const e of master) {
    if (e.status === "cancelled") continue;
    const p = e.extendedProperties?.private ?? {};
    if (!p["sourceId"] || !p["bookingKey"]) {
      plan.foreign.push(String(e.id));
      continue;
    }
    const key = p["bookingKey"];
    const held = copies.get(key);
    if (held) {
      if (idFor && e.id === idFor(key) && held.id !== idFor(key)) {
        plan.duplicates.push(String(held.id));
        copies.set(key, e);
      } else plan.duplicates.push(String(e.id));
      continue;
    }
    copies.set(key, e);
  }
  const jobs = [];
  const ids = /* @__PURE__ */ new Set();
  for (const src of sources) {
    for (const e of src.events) {
      if (e.status === "cancelled" || !e.id) continue;
      if (!isJob(e)) {
        plan.skipped++;
        continue;
      }
      if (ids.has(e.id)) {
        plan.skipped++;
        continue;
      }
      ids.add(e.id);
      jobs.push({ src, e });
    }
  }
  const byKey = /* @__PURE__ */ new Map();
  for (const { e } of jobs) byKey.set(keyOf(e), [...byKey.get(keyOf(e)) ?? [], e]);
  const seen = /* @__PURE__ */ new Set();
  for (const { src, e } of jobs) {
    const shared = byKey.get(keyOf(e));
    const key = shared.length > 1 && keyHolder(shared, copies.get(keyOf(e))) !== e ? `manual:${e.id}` : keyOf(e);
    seen.add(key);
    const want = masterCopy({ original: e, key, calendarId: src.calendarId, label: src.label, detailer: src.detailer, settings: s });
    const have = copies.get(key);
    if (!have) plan.creates.push({ key, body: want });
    else if (!sameCopy(have, want)) plan.updates.push({ id: String(have.id), key, have, body: want, restore: isCancelledCopy(have) });
  }
  for (const [key, copy] of copies) {
    if (seen.has(key)) continue;
    if (isCancelledCopy(copy)) continue;
    plan.missing.push({ id: String(copy.id), key, copy });
  }
  return plan;
}

// ../config/business.json
var business_default = {
  _read_me: [
    "The business's phone number and the count of cars detailed. A mistake in this file fails the build.",
    "phone: today's number, the one every page in the repo is written with. To use a different number, set BUSINESS_PHONE in Netlify (10 US digits, any format) and redeploy: the build swaps it into every published page and script, and the booking emails read the same variable. Leave this value alone unless the pages are rewritten with a new number.",
    'No opening hours: every page says "7 days a week" and nothing more (Elijah, December 22). The times a customer can book come from the calendar.',
    `carsDetailed: how many cars we've detailed, rounded down. The Meet the Team page says it with a plus ("100+ cars detailed"). The five-star review count beside it comes from data/reviews.json.`
  ],
  phone: "(513) 279-2915",
  carsDetailed: 100
};

// lib/site/business.ts
function parsePhone(input) {
  const text = String(input ?? "").trim();
  if (!text) return { error: "it is empty" };
  if (/[^\d\s().+-]/.test(text)) return { error: `"${text}" has characters a phone number does not` };
  let d = text.replace(/\D/g, "");
  if (d.length === 11 && d.startsWith("1")) d = d.slice(1);
  if (d.length !== 10) return { error: `"${text}" is not 10 US digits` };
  if (/^[01]/.test(d)) return { error: `"${text}" has an area code starting with ${d[0]}` };
  return {
    phone: { digits: d, display: `(${d.slice(0, 3)}) ${d.slice(3, 6)}-${d.slice(6)}`, e164: `+1${d}` }
  };
}
function mustParse(input, where) {
  const r = parsePhone(input);
  if ("error" in r) throw new Error(`${where}: the phone number ${r.error}.`);
  return r.phone;
}
var REPO_PHONE = mustParse(business_default.phone, "config/business.json phone");
function businessPhone(env = process.env.BUSINESS_PHONE) {
  return env === void 0 || env.trim() === "" ? REPO_PHONE : mustParse(env, "BUSINESS_PHONE");
}
function swapPhone(text, from, to) {
  if (from.digits === to.digits) return text;
  const [a, b, c2] = [from.digits.slice(0, 3), from.digits.slice(3, 6), from.digits.slice(6)];
  const [x, y, z] = [to.digits.slice(0, 3), to.digits.slice(3, 6), to.digits.slice(6)];
  const re = new RegExp(
    `(?<!\\d)(\\+?1[-. ]?)?(\\()?${a}(\\)(?: |&nbsp;|\\u00a0)?|[-. ])?${b}([-. ])?${c2}(?!\\d)`,
    "g"
  );
  return text.replace(
    re,
    (_m, cc = "", open = "", mid = "", sep = "") => `${cc}${open}${x}${mid}${y}${sep}${z}`
  );
}
function phoneTrace(text, p) {
  const [a, b, c2] = [p.digits.slice(0, 3), p.digits.slice(3, 6), p.digits.slice(6)];
  const m = text.match(new RegExp(`(?<!\\d)(?:1\\D{0,2})?(?:${a}\\D{0,7})?${b}\\D{0,2}${c2}(?!\\d)`));
  return m ? m[0] : null;
}

// ../config/booking-page.json
var booking_page_default = {
  _read_me: [
    "The booking page at 513autoclean.com/book (booking.html), the link on the Google Business Profile.",
    'bookLinks: "page" sends every Book link on the other pages to /book, where the consent boxes are, and the form opens from there (Imperion, November 14, for the toll-free verification). "inline": Book links open the form in place on every page, as before. Switching back is this one word.',
    "bookLinkParams: the address words a Book link uses to carry what it started with into /book: package (a package id), interest (a coming-soon package id), addon (an extra's id, such as stain: its side and that extra are chosen, the package is still theirs to pick), intent (interior or exterior, the catalog's own categories) and browse (the full list). Change a word here and every link, the booking form and the build follow; the values themselves always come from the catalog.",
    "A mistake in this file fails the build."
  ],
  bookLinks: "page",
  bookLinkParams: {
    package: "package",
    interest: "interest",
    addon: "addon",
    intent: "intent",
    browse: "browse"
  }
};

// lib/booking/bookLinks.ts
var KINDS2 = ["package", "interest", "addon", "intent", "browse"];
function load() {
  const p = booking_page_default.bookLinkParams;
  if (!p || typeof p !== "object") throw new Error("config/booking-page.json: bookLinkParams is missing");
  const out = {};
  const seen = /* @__PURE__ */ new Set();
  for (const k of KINDS2) {
    const v = p[k];
    if (typeof v !== "string" || !/^[a-z][a-z0-9_-]{0,19}$/.test(v)) {
      throw new Error(`config/booking-page.json: bookLinkParams.${k} must be a short lowercase word`);
    }
    if (seen.has(v)) throw new Error(`config/booking-page.json: bookLinkParams uses "${v}" twice`);
    seen.add(v);
    out[k] = v;
  }
  return out;
}
var BOOK_LINK_PARAMS = load();
var STAIN_TYPE_PARAM = "stain";
if (Object.values(BOOK_LINK_PARAMS).includes(STAIN_TYPE_PARAM)) throw new Error(`config/booking-page.json: bookLinkParams can't use "${STAIN_TYPE_PARAM}"`);
var BOOK_INTENTS = [...new Set(SEED_CATALOG.packages.map((p) => p.category)), "glass"];
function arrivalValueOk(kind, id) {
  if (kind === "browse") return id === "1";
  if (kind === "intent") return BOOK_INTENTS.includes(id);
  if (kind === "addon") return Boolean(findAddon(id) && !findAddon(id).unavailable);
  return Boolean(findPackage(id));
}
function arrivalQuery(kind, id = "1") {
  if (!kind || !arrivalValueOk(kind, id)) return "";
  return `?${BOOK_LINK_PARAMS[kind]}=${encodeURIComponent(id)}`;
}
function arrivalStainWith(packageId) {
  return `${arrivalQuery("package", packageId)}&${BOOK_LINK_PARAMS.addon}=stain`;
}
function arrivalStainType(id) {
  return `${arrivalQuery("addon", "stain")}${stainType(id) ? `&${STAIN_TYPE_PARAM}=${id}` : ""}`;
}
function parseArrival(search) {
  const q = new URLSearchParams(search || "");
  for (const k of KINDS2) {
    const v = q.get(BOOK_LINK_PARAMS[k]);
    if (v !== null && arrivalValueOk(k, v)) {
      const stain = k === "addon" && v === "stain" ? stainType(q.get(STAIN_TYPE_PARAM))?.id : void 0;
      if (stain) return { kind: k, id: v, stain };
      return k === "package" && q.get(BOOK_LINK_PARAMS.addon) === "stain" ? { kind: k, id: v, addon: "stain" } : { kind: k, id: v };
    }
  }
  return null;
}

// ../config/followup.json
var followup_default = {
  _read_me: [
    "The automatic email to someone who started a booking and left (netlify/functions/_followup.mjs). A change goes live on the next deploy; a mistake fails the build.",
    "delayMinutes: how long after they leave it goes. Coming back to the form stops the clock; leaving again starts it over.",
    "expireMinutes: an email still not sent this long after it was due is dropped, never sent late.",
    "quietDays: at most one email per address in this many days, and none for this many days after that address books.",
    "linkDays: how long the email's finish link works. The email says this number.",
    "perIpPerDay: emails one visitor's connection can cause in a day. perDay: the most this site sends in a day, whoever asks."
  ],
  delayMinutes: 5,
  expireMinutes: 60,
  quietDays: 30,
  linkDays: 14,
  perIpPerDay: 3,
  perDay: 20
};

// lib/booking/quoteLink.ts
var QUOTE_VERSION = 1;
var QUOTE_TTL_HOURS = 24;
function toBase64Url(bytes) {
  let bin = "";
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}
function fromBase64Url(text) {
  const padded = text.replace(/-/g, "+").replace(/_/g, "/");
  const bin = atob(padded + "=".repeat((4 - padded.length % 4) % 4));
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}
var QUOTE_NOTE_MAX = 500;
var QUOTE_LABEL_MAX = 60;
function encodeQuote(payload) {
  const trimmed = {
    ...payload,
    ...Array.isArray(payload.vs) ? { vs: payload.vs.map((v) => v && v.l ? { ...v, l: v.l.slice(0, QUOTE_LABEL_MAX) } : v) } : {},
    ...typeof payload.nt === "string" ? { nt: payload.nt.slice(0, QUOTE_NOTE_MAX) } : {}
  };
  const json = JSON.stringify(trimmed);
  return toBase64Url(new TextEncoder().encode(json));
}
var ttlHours = (payload) => typeof payload.h === "number" && payload.h > 0 ? payload.h : QUOTE_TTL_HOURS;
function decodeQuote(text, nowMs = Date.now()) {
  if (!text) return { ok: false, reason: "empty" };
  let payload;
  try {
    payload = JSON.parse(new TextDecoder().decode(fromBase64Url(text)));
  } catch {
    return { ok: false, reason: "This link is damaged. Ask us to send a fresh one." };
  }
  if (!payload || typeof payload !== "object" || !Array.isArray(payload.vs)) {
    return { ok: false, reason: "This link is damaged. Ask us to send a fresh one." };
  }
  if (payload.v !== QUOTE_VERSION) {
    return { ok: false, reason: "This link is from an older version of our booking page. Ask us for a new one." };
  }
  if (typeof payload.ts !== "number" || !Number.isFinite(payload.ts)) {
    return { ok: false, reason: "This link is damaged. Ask us to send a fresh one." };
  }
  const ageHours = (nowMs - payload.ts * 1e3) / 36e5;
  if (ageHours < -2) {
    return { ok: false, reason: "This link is not valid yet. Check your device's clock." };
  }
  if (ageHours > ttlHours(payload)) {
    return {
      ok: false,
      ageHours,
      reason: `This quote was put together ${Math.round(ageHours / 24) || 1} day${ageHours > 48 ? "s" : ""} ago and has expired. Prices and times move, so ask us for a fresh one.`
    };
  }
  return { ok: true, payload, ageHours };
}
function quoteUrl(payload, base = "https://513autoclean.com/") {
  return `${base.replace(/#.*$/, "")}#q=${encodeQuote(payload)}`;
}

// lib/booking/followup.ts
function readFollowup(from) {
  const n = (field) => {
    const v = from[field];
    if (typeof v !== "number" || !Number.isInteger(v) || v < 1) {
      throw new Error(`config/followup.json: ${field}: must be a whole number, 1 or more`);
    }
    return v;
  };
  return {
    delayMinutes: n("delayMinutes"),
    expireMinutes: n("expireMinutes"),
    quietDays: n("quietDays"),
    linkDays: n("linkDays"),
    perIpPerDay: n("perIpPerDay"),
    perDay: n("perDay")
  };
}
var FOLLOWUP = readFollowup(followup_default);
function greetingName(typed) {
  const first = String(typed ?? "").trim().split(/\s+/)[0] ?? "";
  return new RegExp("^\\p{L}[\\p{L}\\p{M}'\\u2019-]{0,19}$", "u").test(first) ? first : "";
}
function finishLink(resume, { email, name, site, nowMs = Date.now() }) {
  const plain2 = { url: `${site}/book`, packageName: "" };
  const frag = /#q=([A-Za-z0-9_-]+)$/.exec(String(resume ?? "").slice(0, 8e3));
  const got = frag ? decodeQuote(frag[1], nowMs) : null;
  if (!got?.ok || !got.payload) return plain2;
  const p = got.payload;
  const vs = [];
  for (const v of p.vs.slice(0, 6)) {
    if (!v || typeof v !== "object") continue;
    const ids = (Array.isArray(v.p) ? v.p : []).filter((id) => typeof id === "string" && findPackage(id)).slice(0, 4);
    if (!ids.length) continue;
    const addons = (Array.isArray(v.a) ? v.a : []).filter((a) => Array.isArray(a) && findAddon(a[0])?.tiers.some((t) => t.id === a[1])).map((a) => [a[0], a[1]]).slice(0, 20);
    vs.push({
      ...typeof v.z === "string" && vehicleSize(v.z) ? { z: v.z } : {},
      ...v.i === "interior" || v.i === "exterior" || v.i === "both" ? { i: v.i } : {},
      p: ids,
      ...addons.length ? { a: addons } : {},
      ...typeof v.c === "string" && findCorrectionTier(v.c) ? { c: v.c } : {},
      ...typeof v.t === "string" && findCoatingTerm(v.t) ? { t: v.t } : {},
      ...v.g ? { g: 1 } : {}
    });
  }
  const first = vs[0]?.p?.[0];
  if (!first) return plain2;
  const live = liveOffer(p.of);
  const offer = live && live.packageId === first ? live : null;
  const promo = typeof p.pc === "string" ? findPromo(p.pc).promo : null;
  return {
    url: quoteUrl({
      v: p.v,
      ts: Math.floor(nowMs / 1e3),
      h: FOLLOWUP.linkDays * 24,
      vs,
      ct: [name, "", email],
      ...typeof p.sl === "number" && p.sl > nowMs ? { sl: Math.round(p.sl) } : {},
      ...promo ? { pc: promo.code } : {},
      ...offer ? { of: offer.id } : {}
    }, `${site}/${offer ? offer.page : "book"}`),
    packageName: offer ? offer.name : findPackage(first).name
  };
}

// lib/travel/zipGeo.ts
var ZIP_GEO = [
  // Cincinnati core
  { zip: "45220", lat: 39.135, lon: -84.517 },
  { zip: "45219", lat: 39.128, lon: -84.512 },
  { zip: "45216", lat: 39.185, lon: -84.492 },
  { zip: "45217", lat: 39.166, lon: -84.497 },
  { zip: "45223", lat: 39.163, lon: -84.541 },
  { zip: "45225", lat: 39.135, lon: -84.545 },
  { zip: "45232", lat: 39.183, lon: -84.523 },
  { zip: "45229", lat: 39.148, lon: -84.494 },
  { zip: "45206", lat: 39.125, lon: -84.487 },
  { zip: "45207", lat: 39.14, lon: -84.47 },
  { zip: "45212", lat: 39.157, lon: -84.451 },
  { zip: "45202", lat: 39.109, lon: -84.507 },
  { zip: "45214", lat: 39.117, lon: -84.541 },
  { zip: "45224", lat: 39.203, lon: -84.541 },
  { zip: "45237", lat: 39.187, lon: -84.457 },
  { zip: "45208", lat: 39.135, lon: -84.435 },
  { zip: "45209", lat: 39.155, lon: -84.425 },
  { zip: "45213", lat: 39.178, lon: -84.42 },
  { zip: "45226", lat: 39.113, lon: -84.428 },
  { zip: "45227", lat: 39.145, lon: -84.375 },
  { zip: "45215", lat: 39.226, lon: -84.452 },
  { zip: "45211", lat: 39.155, lon: -84.605 },
  { zip: "45238", lat: 39.1, lon: -84.61 },
  { zip: "45239", lat: 39.208, lon: -84.59 },
  { zip: "45231", lat: 39.246, lon: -84.539 },
  { zip: "45230", lat: 39.079, lon: -84.375 },
  { zip: "45233", lat: 39.108, lon: -84.69 },
  { zip: "45236", lat: 39.196, lon: -84.386 },
  { zip: "45243", lat: 39.18, lon: -84.343 },
  { zip: "45244", lat: 39.117, lon: -84.335 },
  { zip: "45245", lat: 39.083, lon: -84.253 },
  { zip: "45255", lat: 39.058, lon: -84.32 },
  { zip: "45240", lat: 39.283, lon: -84.52 },
  { zip: "45246", lat: 39.288, lon: -84.48 },
  { zip: "45241", lat: 39.283, lon: -84.4 },
  { zip: "45242", lat: 39.25, lon: -84.365 },
  { zip: "45249", lat: 39.283, lon: -84.325 },
  { zip: "45247", lat: 39.18, lon: -84.65 },
  { zip: "45248", lat: 39.155, lon: -84.665 },
  { zip: "45251", lat: 39.26, lon: -84.61 },
  { zip: "45252", lat: 39.29, lon: -84.585 },
  { zip: "45150", lat: 39.17, lon: -84.29 },
  { zip: "45140", lat: 39.27, lon: -84.265 },
  { zip: "45069", lat: 39.34, lon: -84.4 },
  { zip: "45011", lat: 39.4, lon: -84.52 },
  { zip: "45013", lat: 39.41, lon: -84.6 },
  { zip: "45014", lat: 39.335, lon: -84.545 },
  { zip: "45015", lat: 39.37, lon: -84.545 },
  { zip: "45040", lat: 39.36, lon: -84.31 },
  { zip: "45036", lat: 39.435, lon: -84.205 },
  { zip: "45066", lat: 39.55, lon: -84.23 },
  { zip: "45044", lat: 39.51, lon: -84.4 },
  { zip: "45005", lat: 39.56, lon: -84.3 },
  { zip: "45056", lat: 39.505, lon: -84.745 },
  { zip: "45030", lat: 39.26, lon: -84.79 },
  { zip: "45103", lat: 39.08, lon: -84.17 },
  // Northern Kentucky
  { zip: "41011", lat: 39.075, lon: -84.52 },
  { zip: "41014", lat: 39.06, lon: -84.505 },
  { zip: "41016", lat: 39.085, lon: -84.545 },
  { zip: "41017", lat: 39.04, lon: -84.545 },
  { zip: "41071", lat: 39.085, lon: -84.487 },
  { zip: "41073", lat: 39.1, lon: -84.475 },
  { zip: "41075", lat: 39.075, lon: -84.45 },
  { zip: "41076", lat: 39.02, lon: -84.44 },
  { zip: "41018", lat: 39.01, lon: -84.6 },
  { zip: "41042", lat: 38.99, lon: -84.635 },
  { zip: "41048", lat: 39.03, lon: -84.7 },
  { zip: "41005", lat: 39.02, lon: -84.73 },
  { zip: "41051", lat: 38.94, lon: -84.545 },
  { zip: "41091", lat: 38.94, lon: -84.68 },
  { zip: "41001", lat: 38.955, lon: -84.39 },
  { zip: "41094", lat: 38.875, lon: -84.61 },
  // Southeast Indiana
  { zip: "47025", lat: 39.1, lon: -84.86 },
  { zip: "47001", lat: 39.06, lon: -84.9 },
  { zip: "47060", lat: 39.25, lon: -84.815 },
  { zip: "47012", lat: 39.42, lon: -85.01 },
  { zip: "47006", lat: 39.3, lon: -85.22 }
];
var BY_ZIP = Object.fromEntries(
  ZIP_GEO.map((p) => [p.zip, p])
);
function zipGeo(zip) {
  return BY_ZIP[(zip || "").trim().slice(0, 5)] ?? null;
}

// lib/booking/myBookings.ts
var NUMBERS = ["linkMinutes", "sessionDays", "pastMonths", "rememberDays", "perEmailPerDay", "perIpPerDay", "perDay"];
function readSignin(from) {
  if (typeof from.enabled !== "boolean") throw new Error("config/signin.json: enabled: must be true or false");
  const out = { enabled: from.enabled };
  for (const f of NUMBERS) {
    const v = from[f];
    if (typeof v !== "number" || !Number.isInteger(v) || v < 1) throw new Error(`config/signin.json: ${f}: must be a whole number, 1 or more`);
    out[f] = v;
  }
  return out;
}
var SIGNIN = readSignin(signin_default);
function cleanEmail(typed) {
  const e = typeof typed === "string" ? typed.trim().toLowerCase() : "";
  return e.length <= 254 && /^[^\s@<>"]+@[^\s@<>"]+\.[^\s@<>"]{2,}$/.test(e) ? e : "";
}
var plain = (s) => String(s ?? "").replace(/<br\s*\/?>|<\/(p|div|li)>/gi, "\n").replace(/<[^>]*>/g, "").replace(/&nbsp;/g, " ").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, "&");
function bookedEmail(e) {
  const who = plain(e.description).split("\n").find((l) => l.startsWith("WHO "));
  return cleanEmail(who?.trim().split(/\s+/).pop());
}
var extraIds = /* @__PURE__ */ new Map();
for (const a of ADDONS) {
  for (const t of a.tiers) extraIds.set(a.tiers.length > 1 ? `${a.name}, ${t.label}` : a.name, [a.id, t.id]);
}
var byLongestName = [...SEED_CATALOG.packages].sort((a, b) => b.name.length - a.name.length);
function vehiclesOf(lines) {
  const shown = [];
  const picks = [];
  let gone = false;
  let inside = false;
  for (const line of lines) {
    if (/^VEHICLE \d+/.test(line)) {
      const label = /\[([^\]]+)\]\s*$/.exec(line)?.[1];
      const size = VEHICLE_SIZES.find((s) => s.label === label);
      shown.push({ size: size?.label ?? "", packages: [], extras: [] });
      picks.push(size ? { z: size.id } : {});
      inside = true;
    } else if (!line.startsWith("  ")) {
      inside = false;
    } else if (inside) {
      const v = shown[shown.length - 1];
      const p = picks[picks.length - 1];
      const text = line.trim();
      if (text.startsWith("+ ")) {
        const ids = extraIds.get(text.slice(2));
        if (ids) {
          v.extras.push(text.slice(2));
          (p.a ??= []).push(ids);
        } else gone = true;
        continue;
      }
      let rest = text;
      while (rest) {
        const pkg = byLongestName.find((x) => rest === x.name || rest.startsWith(`${x.name} + `));
        if (pkg) v.packages.push(pkg.name);
        if (pkg && !pkg.comingSoon) (p.p ??= []).push(pkg.id);
        else gone = true;
        rest = rest.slice((pkg?.name ?? rest.split(" + ")[0]).length + 3);
      }
    }
  }
  for (const p of picks) {
    const sides = new Set((p.p ?? []).map((id) => SEED_CATALOG.packages.find((x) => x.id === id).category));
    if (sides.size > 1) p.i = "both";
    else if (sides.has("interior")) p.i = "interior";
    else if (sides.has("exterior")) p.i = "exterior";
    else if (glassOnly([], (p.a ?? []).map(([id]) => id))) p.i = "glass";
  }
  return { shown, picks, gone };
}
var hadPromo = (lines) => lines.some((l) => /^ {2}.+: -\$/.test(l) && !/^ {2}(Interior \+ exterior discount|Vehicle \d+, )/.test(l));
function changeFacts(e, nowMs) {
  const startMs = Date.parse(e.start?.dateTime ?? "");
  const minutes = (Date.parse(e.end?.dateTime ?? "") - startMs) / 6e4;
  const title = String(e.summary ?? "").trim();
  if (!(minutes > 0 && fitsOneDay(minutes, LONGEST_DAY, 0, 0)) || !(startMs - nowMs >= SCHEDULING.shortNoticeHours * 36e5)) return null;
  if (!isJob(e) || e.status === "cancelled" || /^cancel/i.test(title)) return null;
  const text = plain(e.description);
  if (/\bDay \d+ of \d+\b/.test(title) || /^\s*Day 1 of \d+\. This job runs/m.test(text)) return null;
  const { picks } = vehiclesOf(text.split("\n"));
  const inside = /^\*\* STAIN VISIT\b/m.test(text);
  return { startMs, minutes, hasExterior: !inside && (!picks.length || picks.some((p) => p.i !== "interior")), correction: /correction/i.test(text) };
}
function bookingsFor(events, email, { nowMs, idOf }) {
  const me = cleanEmail(email);
  const upcoming = [];
  const past = [];
  if (!me) return { upcoming, past };
  for (const e of events) {
    const startMs = Date.parse(e.start?.dateTime ?? "");
    if (!Number.isFinite(startMs) || !isJob(e) || /^cancel/i.test(String(e.summary ?? "").trim()) || bookedEmail(e) !== me) continue;
    const text = plain(e.description);
    const lines = text.split("\n");
    const { shown, picks, gone } = vehiclesOf(lines);
    const endMs = Date.parse(e.end?.dateTime ?? "") || startMs;
    (endMs > nowMs ? upcoming : past).push({
      startMs,
      requested: endMs > nowMs && /^SHORT NOTICE/.test(String(e.summary ?? "")),
      vehicles: shown,
      total: /^\s*TOTAL:\s*(\$[\d,]+(?:\.\d\d)?)/m.exec(text)?.[1] ?? "",
      again: { vs: picks, gone, promo: hadPromo(lines) },
      ...idOf && endMs > nowMs ? { id: idOf(e), canChange: changeFacts(e, nowMs) !== null } : {}
    });
  }
  upcoming.sort((a, b) => a.startMs - b.startMs);
  past.sort((a, b) => b.startMs - a.startMs);
  return { upcoming, past };
}

// ../config/experiments.json
var experiments_default = {
  _read_me: [
    "A/B tests. How to run and read one: docs/AB-TESTING.md.",
    "Each visitor in a test is given one version at random, on their first view, and keeps it on later visits (stored in their browser). Nothing is stored for anyone outside a test.",
    "id: short, lower case, letters, digits and dashes (it goes into analytics, so never rename a running test).",
    'status: "off" (everyone sees the first version, nothing recorded), "running" (split and recorded), "ended" (everyone sees the winner, nothing recorded).',
    'versions: name -> share, e.g. {"no-code": 50, "code": 50}. The FIRST is the control: what people outside the test see.',
    'sources (optional): only visitors who arrived through these addresses join, e.g. ["golf"] for 513autoclean.com/golf. Leave it out for everyone.',
    'status "queued" (Elijah, December 22, 2026): the site runs these by itself, one at a time, in this order. Each night it checks the running one; when a version has clearly won it goes to everyone and the next test starts. A test marked "running" by hand comes first: the queue waits for it to end.',
    "auto: the rules for queued tests. enabled false stops them all. minVisitors: visitors each version needs. minWeeks, maxWeeks: the shortest and longest a test runs. sure: how certain a winner must be (0.95 is 95%). lean: how certain at the last week; under it the first version stays.",
    "labels (optional): what each version is called on the owner's results screen.",
    'winner: the version everyone gets once status is "ended".',
    'On a page, an element shown for one version only: <p data-exp="golf-code:code">...</p>. In code: window.AC_EXP("golf-code") returns the version.',
    "Which version a booking saw is printed in the booking email and the calendar event, so bookings can be counted even when the visitor declined analytics.",
    "A mistake in this file fails the build."
  ],
  auto: {
    enabled: true,
    minVisitors: 150,
    minWeeks: 2,
    maxWeeks: 6,
    sure: 0.95,
    lean: 0.8
  },
  experiments: [
    {
      id: "golf-code",
      name: "Golf page: show the GOLF10 code, or only the student story",
      status: "off",
      sources: [
        "golf"
      ],
      versions: {
        "no-code": 50,
        code: 50
      },
      note: "Owner, November 11, 2026: a discount may not be needed because the story sells. Start the week the golf booklets reach golfers (spring into summer 2027): the checklist is in docs/AB-TESTING.md, 'When to start the golf code test'."
    },
    {
      id: "hero-headline",
      name: "Home hero headline: Greater Cincinnati, Cincinnati, or across the 513",
      status: "ended",
      winner: "greater-cincinnati",
      versions: {
        "greater-cincinnati": 34,
        cincinnati: 33,
        "the-513": 33
      },
      note: "Emmett, November 16, 2026: a first, low-stakes test to prove the A/B system end to end (split, stickiness, the version in booking emails and calendar events, GA4 and Clarity). Question: does the place in the headline change bookings per home-page visitor? Words: index.html <h1> (data-exp-words). Mockups: docs/mockups/eNov16-hero-513-mockups.png. Started November 26, 2026, when eNov14 went live (about 7:25 PM Eastern). Stop on December 24, 2026 (4 weeks): then set status ended with the winner. Expect a lean, not proof, at our traffic. Ended December 23, 2026 (Elijah), a day early. Result: no winner. Two online bookings in the four weeks: one saw greater-cincinnati, the other was in no test. The first version stays. Visitor counts were not read."
    },
    {
      id: "quote-words",
      name: 'Home: "Get a quote" or "Ask for a price"',
      status: "queued",
      labels: { quote: "Get a quote", price: "Ask for a price" },
      versions: { quote: 50, price: 50 }
    },
    {
      id: "home-reviews",
      name: "Home: three reviews, or just one",
      status: "queued",
      labels: { three: "Three reviews", one: "One review" },
      versions: { three: 50, one: 50 }
    },
    {
      id: "book-words",
      name: 'Home: "Book Now" or "See times & prices"',
      status: "queued",
      labels: { book: "Book Now", times: "See times & prices" },
      versions: { book: 50, times: 50 }
    },
    {
      id: "home-buttons",
      name: 'Home top: three buttons, or two (no "See prices")',
      status: "queued",
      labels: { three: "Three buttons", two: "Two buttons" },
      versions: { three: 50, two: 50 }
    },
    {
      id: "home-lines",
      name: "Home top: two lines of text, or one",
      status: "queued",
      labels: { two: "Two lines", one: "One line" },
      versions: { two: 50, one: 50 }
    }
  ]
};

// lib/site/abTests.ts
var AB_TESTS = experiments_default.experiments;
var AB_AUTO = experiments_default.auto;
var EMPTY_AB = { rev: 0, current: null, done: {}, paused: false };
var DAY3 = 864e5;
var manualOn = (tests) => tests.some((t) => t.status === "running");
var isHeld = (tests, state, auto = AB_AUTO) => !auto.enabled || state.paused || manualOn(tests);
function keepClock(tests, s, now, auto = AB_AUTO) {
  if (isHeld(tests, s, auto)) return s.heldSince || !s.current ? s : { ...s, heldSince: now };
  if (!s.heldSince) return s;
  const { heldSince, ...rest } = s;
  if (!s.current) return rest;
  const from = Math.max(heldSince, s.current.startedAt);
  return { ...rest, current: { ...s.current, startedAt: s.current.startedAt + Math.ceil(Math.max(0, now - from) / DAY3) * DAY3 } };
}
function nextInQueue(tests, state, auto = AB_AUTO) {
  if (isHeld(tests, state, auto)) return null;
  return tests.find((t) => t.status === "queued" && !state.done[t.id])?.id ?? null;
}
function resolveTests(tests, state, preview = false, auto = AB_AUTO) {
  let first = preview && auto.enabled;
  return tests.map((t) => {
    if (t.status !== "queued") return t;
    const done = state?.done[t.id];
    if (done) return { ...t, status: "ended", winner: done.winner };
    const on = !!state && state.current?.id === t.id && !isHeld(tests, state, auto);
    if (on || first && !state?.current) {
      first = false;
      return { ...t, status: "running" };
    }
    return { ...t, status: "off" };
  });
}
function chanceBest(rows) {
  const N = 4e3;
  const cells = rows.map(({ hits, of }) => {
    const h = Math.min(hits, of), logs = new Float64Array(N);
    let top = -Infinity;
    for (let i = 0; i < N; i++) {
      const p = (i + 0.5) / N;
      const v = h * Math.log(p) + (of - h) * Math.log(1 - p);
      logs[i] = v;
      if (v > top) top = v;
    }
    let sum = 0;
    for (let i = 0; i < N; i++) {
      const v = Math.exp(logs[i] - top);
      logs[i] = v;
      sum += v;
    }
    for (let i = 0; i < N; i++) logs[i] = logs[i] / sum;
    return logs;
  });
  const below = rows.map(() => 0), best = rows.map(() => 0);
  for (let i = 0; i < N; i++) {
    cells.forEach((c2, k) => {
      let q = c2[i];
      cells.forEach((d, j) => {
        if (j !== k) q *= below[j] + d[i] / 2;
      });
      best[k] = best[k] + q;
    });
    cells.forEach((c2, k) => {
      below[k] = below[k] + c2[i];
    });
  }
  const all = best.reduce((a, b) => a + b, 0);
  return best.map((b) => b / all);
}
function lopsided(test, counts) {
  const names = Object.keys(test.versions), n = names.reduce((a, v) => a + (counts[v]?.see ?? 0), 0);
  const share = names.reduce((a, v) => a + test.versions[v], 0);
  if (n < 200) return false;
  return names.some((v) => {
    const p = test.versions[v] / share;
    return Math.abs((counts[v]?.see ?? 0) - n * p) > 3.9 * Math.sqrt(n * p * (1 - p));
  });
}
function decide(test, counts, startedAt, now, auto = AB_AUTO) {
  const names = Object.keys(test.versions), first = names[0];
  const days = Math.floor((now - startedAt + DAY3 / 24) / DAY3), weeks = Math.floor(days / 7);
  if (weeks < 1 || days % 7 !== 0) return null;
  if (lopsided(test, counts)) return { winner: first, why: "uneven" };
  const rows = names.map((v) => ({ of: counts[v]?.see ?? 0, hits: counts[v]?.click ?? 0, leads: counts[v]?.lead ?? 0 }));
  const last = weeks >= auto.maxWeeks;
  if (weeks < auto.minWeeks || !last && rows.some((r) => r.of < auto.minVisitors)) return null;
  if (last && rows.some((r) => r.of < auto.minVisitors / 2)) return { winner: first, why: "same" };
  const odds = chanceBest(rows), k = odds.indexOf(Math.max(...odds));
  const enough = odds[k] >= (last ? auto.lean : auto.sure);
  if (!enough) return last ? { winner: first, why: "same" } : null;
  if (k !== 0) {
    const [mine] = chanceBest([{ hits: rows[k].leads, of: rows[k].of }, { hits: rows[0].leads, of: rows[0].of }]);
    if (mine < 0.1) return { winner: first, why: "bookings" };
  }
  return { winner: names[k], why: odds[k] >= auto.sure ? "clear" : "lean" };
}

// lib/server-entry.ts
function priceFromWire(wire, opts = {}) {
  const rejected = [];
  const vehicles = (wire.vehicles ?? []).map((raw) => ({ ...raw, ...upgradeLegacy(raw.packageIds ?? [], raw.addons ?? []) })).map((wv) => {
    const size = wv.sizeId ? vehicleSize(wv.sizeId) : void 0;
    if (wv.sizeId && !size) rejected.push(`unknown size ${wv.sizeId}`);
    const packages = [];
    for (const id of wv.stain ? [] : wv.packageIds ?? []) {
      const p = findPackage(id);
      if (!p) {
        rejected.push(`unknown package ${id}`);
        continue;
      }
      packages.push({
        id: p.id,
        name: p.name,
        category: p.category,
        priceCents: p.priceCents,
        durationMin: p.durationMin
      });
    }
    const addons = [];
    for (const a of wv.addons ?? []) {
      const def = findAddon(a.addonId);
      const tier = def?.tiers.find((t) => t.id === a.tierId);
      if (!def || !tier || tier.priceCents === null) {
        rejected.push(`unknown or unpriced add-on ${a.addonId}/${a.tierId}`);
        continue;
      }
      addons.push({
        id: def.id,
        name: def.name,
        tierId: tier.id,
        tierLabel: tier.label,
        priceCents: tierPriceFor(tier, wv.packageIds ?? []),
        durationMin: tier.durationMin
      });
    }
    const flat = glassOnly(packages.map((p) => p.id), addons.map((a) => a.id));
    let correction;
    if (wv.correction) {
      const tier = findCorrectionTier(wv.correction.tierId);
      const term = findCoatingTerm(wv.correction.coatingId);
      if (!tier || !term) {
        rejected.push(`unknown correction ${wv.correction.tierId}/${wv.correction.coatingId}`);
      } else {
        correction = {
          tierId: tier.id,
          tierLabel: tier.label,
          addCents: tier.addCents,
          addMin: tier.addMin,
          coatingId: term.id,
          coatingLabel: term.label,
          coatingAddCents: term.addCents,
          ...wv.correction.noGarage ? { canopyCents: CORRECTION_RULES.canopyCents } : {}
        };
      }
    }
    return {
      label: wv.label ?? "Vehicle",
      sizeUpchargeCents: flat ? 0 : size?.upchargeCents ?? 0,
      sizeExtraMin: flat ? 0 : size?.extraMin ?? 0,
      sizeLabel: size?.label ?? "",
      packages,
      addons,
      ...correction ? { correction } : {}
    };
  });
  const nowMs = opts.nowMs ?? Date.now();
  const offer = wire.offer ? liveOffer(wire.offer) : void 0;
  if (wire.offer && !offer) rejected.push(`offer not available ${wire.offer}`);
  const rushWin = rushWindow(
    { source: wire.source ?? null, packageIds: wire.vehicles.flatMap((v) => v.packageIds ?? []), offer: Boolean(offer) },
    nowMs
  );
  const priority = wire.slot ? slotNeedsPriority(wire.slot, nowMs, rushWin) : false;
  const feesAt = (slot, by) => ({
    startMinutesLocal: localMinutesOfDay(slot),
    priorityBooking: slotNeedsPriority(slot, nowMs, rushWin),
    weekend: isWeekendStart(slot, vehicles.some((v) => "correction" in v)),
    ...by.timeOfDayWaived ? { timeOfDayWaived: true } : {},
    ...typeof by.blockFeeBp === "number" ? { blockFeeBp: by.blockFeeBp } : {}
  });
  const payInFull = opts.payInFull ?? false;
  const cart = {
    vehicles,
    // A measured drive wins. The ZIP band estimate is the fallback for a
    // site without a Maps key, and prices an uncovered ZIP as no travel
    // rather than guessing.
    oneWayMinutes: opts.measuredOneWayMinutes ?? (wire.zip ? estimateOneWayMinutes(wire.zip) : null),
    // Priority is DERIVED from the slot. The browser used to send a boolean
    // and this trusted it, which was a 20% discount for anyone who edited one
    // word of the request. Without a slot there is no window to be inside.
    surchargeContext: wire.slot ? feesAt(wire.slot, opts) : null,
    ...wire.laterSlots?.length ? { laterContexts: wire.laterSlots.map((s, i) => feesAt(s, opts.later?.[i] ?? {})) } : {},
    zip: wire.zip ?? null,
    ...payInFull ? { payInFull: true } : {},
    ...wire.promoCode ? { promoCode: wire.promoCode } : {},
    ...offer ? { offer } : {},
    ...wire.visits ? { visits: Math.max(1, Math.min(wire.visits, wire.vehicles.length || 1)) } : {}
  };
  const q = quote(cart, DEFAULT_RULES, SEED_TAX_TABLE);
  return {
    totalCents: q.totalCents,
    serviceSubtotalCents: q.serviceSubtotalCents,
    surchargeBp: q.surchargeBp,
    serviceDurationMin: q.serviceDurationMin,
    vehicleMinutes: q.vehicleMinutes,
    oneWayMinutes: cart.oneWayMinutes,
    priority,
    travelSource: opts.measuredOneWayMinutes != null ? "routes" : cart.oneWayMinutes != null ? "estimate" : "none",
    travelCents: q.travelCents,
    promoCode: q.promoCode,
    promoDiscountCents: q.promoDiscountCents,
    lines: q.lines.map((l) => ({ label: l.label, amountCents: l.amountCents })),
    rejected
  };
}
function wireNeeds(wire) {
  if (wire.kind === "advice") return wire.vehicles?.[0]?.stain ? ["interior"] : ["interior", "exterior", "correction", "coating", "restoration"];
  const vs = wire.vehicles ?? [];
  const pkgIn = (cat) => vs.some((v) => (v.packageIds ?? []).some((id) => findPackage(id)?.category === cat));
  const eitherWay = (v, def) => Boolean(def?.alsoOn) && (v.packageIds ?? []).some((id) => findPackage(id)?.category === def.alsoOn);
  const addIn = (scope) => vs.some((v) => (v.addons ?? []).some((a) => {
    const def = findAddon(a.addonId);
    return def?.scope === scope && !eitherWay(v, def);
  }));
  const addId = (ids) => vs.some((v) => (v.addons ?? []).some((a) => ids.includes(a.addonId)));
  const needs = [];
  if (pkgIn("interior") || addIn("interior")) needs.push("interior");
  if (pkgIn("exterior") || addIn("exterior")) needs.push("exterior");
  if (vs.some((v) => Boolean(v.correction)) || addId(["paint-correction", "paint-polish"])) needs.push("correction");
  if (addId(["ceramic-coating"])) needs.push("coating");
  for (const v of vs) for (const a of v.addons ?? []) {
    const w = findAddon(a.addonId)?.work;
    if (w && !needs.includes(w)) needs.push(w);
  }
  return needs;
}
export {
  AB_AUTO,
  AB_TESTS,
  ADDONS,
  ADVICE_DECLINE,
  ADVICE_HOLD_MIN,
  ADVICE_NEXT,
  AD_TERMS_COVER,
  ARRIVAL_WINDOW_MIN,
  BOOK_INTENTS,
  BOOK_LINK_PARAMS,
  CANCELLED_PREFIX,
  CAPABILITIES,
  CHECKOUT_METHODS,
  COATING_COVERAGE,
  COATING_EXPLAINER,
  CORRECTION_RULES,
  CORRECTION_TIERS,
  DEFAULT_RULES,
  DRAFT_KEEP_DAYS,
  EMPTY_AB,
  FOLLOWUP,
  GIFT_CARDS,
  JOBS_SYNC_DETAILER,
  JOBS_SYNC_OFFICE,
  JOBS_SYNC_SKIP_TITLE,
  LEGAL,
  LONG_JOB_STARTS,
  MASTER_CALENDAR,
  MAX_BOOKING_CENTS,
  MAX_ONE_WAY_MINUTES,
  OFFERS,
  REPO_PHONE,
  SALES_TAX,
  SCHEDULING,
  SEED_CATALOG,
  SHOW_EXTERIOR,
  SIGNIN,
  SIZE_WORDS,
  STAIN_FEES,
  STAIN_NEXT,
  STAIN_VISIT,
  VEHICLE_SIZES,
  ZIP_RANGES,
  addonIcon,
  addonsFor,
  adviceMinutes,
  adviceNext,
  arrivalQuery,
  arrivalStainType,
  arrivalStainWith,
  blockFeeAt,
  bookedEmail,
  bookingsFor,
  businessPhone,
  busyCalendars,
  canDo,
  cancelledPatch,
  changeFacts,
  checkMasterCalendar,
  checkRange,
  cincinnatiDay,
  cleanEmail,
  colorFor,
  componentsOf,
  copyFor,
  copyPatch,
  coverTable,
  coverage,
  decide,
  dollarsToCents,
  driveTooFar,
  estimateOneWayMinutes,
  expiresOn,
  findAddon,
  findPackage,
  finishLink,
  freeStarts,
  giftCardProblems,
  giftOffer,
  greetingName,
  isCancelledCopy,
  isHeld,
  isJob,
  isLive,
  isOffered,
  keepClock,
  keyOf,
  legalFingerprint,
  liveProcessors,
  loadWindow,
  localDayStart,
  localMinutesOfDay,
  longDate,
  lookupZip,
  masterCopy,
  masterDescription,
  masterTitle,
  maxTaxRateBp,
  mergeBusy,
  mileageFeeCents,
  multiDayEvents,
  nextInQueue,
  notAJob,
  offeredAddons,
  offeredPackages,
  packagesFor,
  parseArrival,
  parseDetailers,
  parseIcsBusy,
  parsePhone,
  phoneTrace,
  placeFor,
  planMirror,
  priceFromWire,
  resolveTests,
  saleEndedNext,
  saleOn,
  salePriceCents,
  sameCopy,
  slotStillFree,
  sourceIdOf,
  splitSourceId,
  stainEstimate,
  stainInterior,
  stainMinutes,
  stainNext,
  stainType,
  swapPhone,
  taxOn,
  taxPlace,
  tierPriceFor,
  titleDetailer,
  unavailableReason,
  upgradeLegacy,
  validateWire,
  vehicleSize,
  waivesFeeAt,
  wireNeeds,
  zipGeo
};
