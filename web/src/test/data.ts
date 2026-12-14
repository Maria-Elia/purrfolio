import type { Cat, Me, Person, PublicSettings, StaffCat, ThreadDetail } from "../api/client";

export const SETTINGS: PublicSettings = {
  org_name: "Test Rescue",
  source_url: "https://github.com/example/purrfolio",
  regions: ["Chania", "Heraklion"],
  vaccines: ["Rabies", "RCP"],
  impressum_url: "https://rescue.example/impressum",
  privacy_url: "https://rescue.example/datenschutz",
  publish_mode: "auto",
  max_photos_per_cat: 10,
  max_videos_per_cat: 3,
  max_video_seconds: 30,
  max_video_upload_mb: 200,
  archive_video_grace_days: 30,
  translation_enabled: false,
  org_address: "Hauptstr. 1, 12345 Musterstadt",
  privacy_email: "datenschutz@rescue.example",
  processors: ["Host GmbH, Hosting, Deutschland", "Mail SAS, E-Mail-Versand, Frankreich"],
  adopter_retention_days: 90,
  session_days: 90,
  adoption_text_de: null,
  adoption_text_en: null,
  translates: false,
  translator: null,
  analytics: null,
};

export const CAT: Cat = {
  id: "0b0f1f6e-0000-4000-8000-000000000001",
  name: "Luna",
  sex: "female",
  birth_date: "2026-03-01",
  birth_date_precision: "month",
  color: null,
  drawing: null,
  description: "Luna wurde am Hafen gefunden.",
  description_lang: "de",
  description_translation: null,
  status: "available",
  available_from: null,
  neutered: "yes",
  fiv: "negative",
  fiv_tested_at: "2026-11-02",
  felv: "not_tested",
  felv_tested_at: null,
  dewormed_at: null,
  microchip: true,
  eu_passport: null,
  special_needs: null,
  energy: 4,
  affection: null,
  personality: null,
  personality_lang: null,
  personality_translation: null,
  good_with_cats: "yes",
  good_with_dogs: "unknown",
  good_with_kids: "no",
  indoor_only: "unknown",
  region: "Chania",
  travel_ready_date: null,
  vaccinations: [
    { id: "0b0f1f6e-0000-4000-8000-0000000000aa", vaccine: "Rabies", given_on: "2026-10-01" },
  ],
  media: [
    {
      id: "0b0f1f6e-0000-4000-8000-0000000000bb",
      kind: "photo",
      status: "ready",
      position: 0,
      duration_seconds: null,
      thumb_url: "/media/a-thumb.webp",
      full_url: "/media/a-full.webp",
      video_url: null,
    },
  ],
};

export const ME: Me = {
  id: "0b0f1f6e-0000-4000-8000-000000000002",
  email: "kim@example.org",
  name: "Kim",
  role: "adopter",
  language: "de",
  notify_mode: "all",
  expires_at: "2027-03-11T12:00:00Z",
};

export const THREAD: ThreadDetail = {
  id: "0b0f1f6e-0000-4000-8000-000000000003",
  cat_id: CAT.id,
  cat_name: "Luna",
  cat_thumb_url: null,
  cat_drawing: null,
  adopter: null,
  created_at: "2026-12-10T10:00:00Z",
  last_message_at: "2026-12-10T11:00:00Z",
  waiting_since: null,
  last_message: {
    author: { name: "Anna", role: "rescuer" },
    mine: false,
    body: "Ja, sie lebt hier mit zweien.",
  },
  unread: false,
  messages: [
    {
      id: "0b0f1f6e-0000-4000-8000-000000000004",
      author: { name: "Kim", role: "adopter" },
      mine: true,
      body: "Mag Luna Hunde?",
      created_at: "2026-12-10T10:00:00Z",
    },
    {
      id: "0b0f1f6e-0000-4000-8000-000000000005",
      author: { name: "Anna", role: "rescuer" },
      mine: false,
      body: "Ja, sie lebt hier mit zweien.",
      created_at: "2026-12-10T11:00:00Z",
    },
  ],
};

export const RESCUER: Me = {
  ...ME,
  id: "0b0f1f6e-0000-4000-8000-000000000006",
  email: "anna@example.org",
  name: "Anna",
  role: "rescuer",
  expires_at: null,
};

/** Anna's cat, the way Anna sees it. */
export const MY_CAT: StaffCat = {
  ...CAT,
  rescuer_id: RESCUER.id,
  rescuer_name: RESCUER.name,
  keep_hidden: false,
  adopted_at: null,
  deceased_at: null,
  adoption_details: null,
  created_at: "2026-12-01T10:00:00Z",
  updated_at: "2026-12-01T10:00:00Z",
  archived_at: null,
  published_at: null,
  is_public: true,
  completeness: 52,
  missing: [
    "color",
    "felv",
    "dewormed_at",
    "eu_passport",
    "affection",
    "personality",
    "good_with_dogs",
    "indoor_only",
  ],
};

export const ADMIN: Me = {
  ...RESCUER,
  id: "0b0f1f6e-0000-4000-8000-000000000007",
  email: "eleni@example.org",
  name: "Eleni",
  role: "admin",
};

export const OPERATOR: Me = {
  ...RESCUER,
  id: "0b0f1f6e-0000-4000-8000-000000000008",
  email: "operator@example.org",
  name: "Maria",
  role: "operator",
};

const person = ({ id, email, name, role, language, expires_at }: Me): Person => ({
  id,
  email,
  name,
  role,
  language,
  expires_at,
  active: true,
  created_at: "2026-10-01T10:00:00Z",
  last_active_at: "2026-12-01T10:00:00Z",
  expiry_pinned: false,
  deletes_at: null,
  cat_count: 0,
});

/** Nikos never logged in, and Petros has lost access. */
export const PEOPLE: Person[] = [
  person(OPERATOR),
  person(ADMIN),
  { ...person(RESCUER), cat_count: 12 },
  {
    ...person(RESCUER),
    id: "0b0f1f6e-0000-4000-8000-000000000009",
    email: "nikos@example.org",
    name: "Nikos",
    last_active_at: null,
  },
  {
    ...person(RESCUER),
    id: "0b0f1f6e-0000-4000-8000-00000000000a",
    email: "petros@example.org",
    name: "Petros",
    active: false,
    deletes_at: "2027-01-05T10:00:00Z",
  },
  person(ME),
];
