# Trace

> **Status:** Early version - playable, but still a work in progress with more development and polish planned.

**Trace** is a browser-based 'Krillion' style trivia game where the rarer your answer, the deeper you sink.

![Landing](assets/1.png)

You get **7 prompts** and **25 seconds** each. Instead of just rewarding "correct" answers, Trace scores how obscure your answer is using live Wikipedia data—pulling you down from the sunlit surface all the way toward the Hadal trench.

---

## How It Works

1. You're given a prompt (e.g., *Name a river*, *Name a programming language*, *Name a board game*).

![question frame](assets/2.png)

2. Type a single answer before the 25-second timer runs out.
   - **Live Autocorrect:** As you type, Trace suggests matching Wikipedia entries right above the input box. Press `Tab` (or click the pill) to fill it in.
   - **Inline Miss Warnings:** If an answer doesn't land anything, the game doesn't kick you to the next prompt—it flashes a warning so you can adjust and try again before time runs out.

![suggestions & flash warnings](assets/3.png)

3. Each valid answer drops you deeper based on its rarity tier:

![ans check](assets/4.png)

| Tier | Points | Description |
| :--- | :--- | :--- |
| **Surface** | 0–19 | Very famous |
| **Shallows** | 20–39 | Well known |
| **Midwater** | 40–59 | Moderately known |
| **Deep** | 60–79 | Niche |
| **Abyssal** | 80–93 | Very rare |
| **Unindexed** | 94–100 | Obscure |

Reach near **700 points** to hit the bottom of the Hadal trench and find the sunken treasure.

---

## The Scoring Engine

Trace doesn't use a static answer bank. Every guess is validated and scored live in the browser using:
- **30-day Wikipedia pageviews (80% weight)** via the Wikimedia REST API
- **Mainspace backlink count (20% weight)** via the MediaWiki API

Both signals are scaled logarithmically (`log10`) with a baseline floor offset and a power curve (`CURVE_P = 0.9`) so that mainstream topics stay near the surface, niche-but-known answers spread across *Shallows* and *Midwater*, and genuinely obscure finds earn *Deep* to *Unindexed* scores.

$$
\text{fame} = 0.80 \cdot \text{norm}_{\log_{10}}(\text{views}) + 0.20 \cdot \text{norm}_{\log_{10}}(\text{links})
$$
$$
\text{points} = \text{round}\big(100 \cdot (1 - \text{fame})^{0.9}\big)
$$

Depth scales dynamically with `PROMPTS.length`, so `MAX_SCORE` and `METERS_PER_PT` automatically adjust whether you play 5, 7, or more prompts.

![final result](assets/5.png)

---

## How It Was Built

Full transparency: the UI, styling, canvas effects, and boilerplate code were **vibe coded** with AI assistance.

However, the **game engine logic, rarity math, scoring calibration, validation rules, and edge-case debugging** (like tuning the `log10` curve so niche answers don't collapse into *Surface*, syncing autocorrect with the scoring filter, tightening regex exclusions, and fixing duplicate-hint search bugs) were **thought through, tested, and experimented by me**.

---

## Early Version Notice

This is currently an **early prototype**. Expect rough edges, evolving scoring calibration, and further development across prompts, validation accuracy, UI/UX, and visual polish as I continue building it out.

---

## Running Locally

No build step or dependencies required-just static HTML, CSS, JavaScript, and image assets (`index.html`, `styles.css`, `app.js`, and `assets/`).

Clone the repository and open `index.html` in a browser (or serve it locally with `python3 -m http.server 8000`).