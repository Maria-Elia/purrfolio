# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Stack

React + Vite single-page app, installable as a PWA (`vite-plugin-pwa`), react-i18next, TypeScript types generated from the API's OpenAPI spec. Served as static files next to the FastAPI backend.

## Users

- **Adopters**, mostly in Germany: browse the public gallery on their phones, often arriving from a shared link, and ask about a particular cat.
- **Rescuers** on Crete, German- or English-speaking: use the app almost only on phones, sometimes on weak mobile connections, between feeding, vet trips and transport.
- **Rescue admins** in Germany: curate content, manage rescuers, export data.
- **Operator**: the person who hosts and pays for an installation.

## Product Purpose

Cat profiles for animal rescues. Rescuers maintain their cats' photos, videos and facts themselves; adopters browse and ask questions. A cat can start with nothing but a photo and is completed over time: every field is shown, and saving needs none of them. Success: pilot rescuers create at least five cats with a video each without asking for help.

## Positioning

The person who looks after the cat writes the profile and answers the adopter's question directly, without the organization relaying messages.

## Operating Context

Before Purrfolio, rescuers posted bits of information into a WhatsApp group and one volunteer turned that into an Excel sheet. More than 300 cats. Adopters arrive from the rescue's website and from links shared in chats.

## Capabilities and Constraints

- One organization per installation; first installation is Hope for Paws Kreta e.V. (HfP).
- Email one-time codes instead of passwords. Adopters sign up when they ask their first question.
- Question threads are private: the adopter, the cat's rescuer, admins.
- Unknown facts are shown as unknown, never hidden or guessed. All birth dates are estimates.
- Interface in German and English.
- Gallery filters: sex, region, status, gets along with cats, dogs, kids.
- No cookie banner: only a session cookie, no analytics, self-hosted fonts, no external scripts.
- Out of scope: swipe matching, favourites, weekly digests.
- AGPL-3.0.

## Brand Commitments

Purrfolio has its own visual identity. Each installation adds the rescue's name and logo. The rescue's site style is not a constraint.

## Evidence on Hand

- No real cat photos yet. Freely licensed stock photos stand in during development.
- Adoption numbers and testimonials do not exist and must not be invented.

## Product Principles

- The cat leads; the interface recedes around its photos.
- Honest about gaps: a missing fact is an invitation to ask.
- Seconds, not duties: the form shows every field and marks what the gallery needs; saving works without.
- Works on a weak connection and a cheap phone.
