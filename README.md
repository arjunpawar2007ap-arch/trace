# Trace

> **Play live:** **[https://arjunpawar2007ap-arch.github.io/trace/](https://arjunpawar2007ap-arch.github.io/trace/)**
> **Status:** Early version — playable, with a new daily dive dropping automatically every day at **12:00 AM IST**.

<video src="[https://github.com/arjunpawar2007ap-arch/trace/raw/main/assets/demo.mp4](https://github.com/arjunpawar2007ap-arch/trace/raw/main/assets/demo.mp4)" controls></video>

**Trace** is a browser-based 'Krillion' style trivia game where the rarer your answer, the deeper you sink.

You get **7 prompts** and **25 seconds** each. Instead of just rewarding "correct" answers, Trace scores how obscure your answer is using live Wikipedia data—pulling you down from the sunlit surface all the way toward the Hadal trench.

---

## How It Works

1. You're given a prompt (e.g., *Name a river*, *Name a programming language*, *Name a board game*).

2. Type a single answer before the 25-second timer runs out.
   - **Live Autocorrect:** As you type, Trace suggests matching Wikipedia entries right above the input box. Press `Tab` (or click the pill) to fill it in.
   - **Inline Miss Warnings:** If an answer doesn't land anything, the game doesn't kick you to the next prompt—it flashes a warning so you can adjust and try again before time runs out.

3. Each valid answer drops you deeper based on its rarity tier:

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

## Daily Dives (Automated)

Every day at **12:00 AM IST (18:30 UTC)**, a scheduled GitHub Actions workflow (`.github/workflows/daily-dive.yml`) pulls the day's 7-prompt dive from an encrypted repository secret (`DAILY_DIVES_JSON`) and publishes it to `today.json`.

- All players get the exact same 7 prompts each day.
- Upcoming dives stay completely hidden from the public repo and git history.
- `app.js` loads `today.json` dynamically on page load (with a built-in fallback set if opened offline).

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

List articles (`List of ...`) are filtered out during both autocorrect and scoring so guesses land on the main topic page.

---

## How It Was Built

Full transparency: the UI, styling, canvas effects, and boilerplate code were **vibe coded** with AI assistance.

However, the **game engine logic, rarity math, scoring calibration, validation rules, and edge-case debugging** (like tuning the `log10` curve so niche answers don't collapse into *Surface*, syncing autocorrect with the scoring filter, tightening regex exclusions, filtering out `List of...` pages, and fixing duplicate-hint search bugs) were **thought through, tested, and experimented by me**.

---

## Early Version Notice

This is currently an **early prototype**. Expect rough edges, evolving scoring calibration, and further development across prompts, validation accuracy, UI/UX, and visual polish as I continue building it out.

---

## Credits & Tools Used

- **Game logic, rarity math, calibration & debugging:** Arjun Pawar
- **Code & architecture:** Claude Sonnet 5.6
- **Design & concepting:** Gemini Helium
- **Ocean world background, art & video:** Perchance AI & Remotion
- **Live data:** Wikimedia REST API (pageviews) & MediaWiki API (backlinks)