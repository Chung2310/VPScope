# VPScope Design System

Updated: 2026-12-10

## Direction

**Concept:** Treat VPScope as a service observatory. An SSH snapshot is the source reading; Docker and monitor checks are measurements; an incident is the moment a signal changes. The page should feel like a careful operator's instrument, not a generic SaaS dashboard.

**Qualities:** precise, tactile, calm under pressure.

**Avoid:** template split heroes in every direction, floating dashboard cards, decorative neon, fake live data, and perpetual idle motion.

**Production default:** Monitoring rack. Compare all directions at `/?designs=1`; the design query selects a shareable edition.

- Signal uses a navy steel rack, segmented meters, and selectable SSH samples.
- Pulse uses a paper incident journal, a Georgia headline, and timestamped entries. The active entry advances on request.
- Telemetry uses an instrument face, an amber bar trace, and a keyboard-accessible time slider.

### References and specific takeaways

- [Grafana Explore](https://grafana.com/docs/grafana/latest/visualizations/explore/get-started-with-explore/): put a time-series plot beside the information needed to inspect it. Applied to the Telemetry graph and labeled resource readings.
- [Netdata live charts](https://www.netdata.cloud/features/visualization/live/): make a chart the primary evidence for server health. VPScope polls every ten seconds, so the preview uses a finite trace sweep rather than pretending to stream continuously.
- [Better Stack incident handling](https://betterstack.com/docs/uptime/working-with-incidents/): show failure, open incident, and recovery as one understandable sequence. Applied to the incident timeline.
- Existing VPScope dashboard: retain its navy, indigo, green, and amber state vocabulary and its terms for VPS, Docker, monitor, and incident.

## Page task and facts

The visitor needs to understand what VPScope watches, how it records changes, how credentials are protected, and how to create a Free account or sign in. The primary action opens `/dashboard?auth=register`; sign-in opens `/dashboard?auth=login`.

Verified product facts: SSH snapshots run every ten seconds; monitors support HTTP/HTTPS, TCP, and container status; monitor failures create incidents and recovery closes them automatically; SSH host fingerprints are shown before a private key is sent; stored SSH keys and passphrases use AES-256-GCM; public reports omit VPS and container names; Free includes one VPS, five monitors, one alert channel, and one day of monitor history. All sample measurements in the hero are labeled as illustrative.

## Design tokens and geometry

- Content max: 1184px. Minimum supported viewport: 320px.
- Spacing: 4, 8, 12, 16, 24, 32, 48, 64, 80px.
- Control radius: 8px; panel radius: 12px; Signal Map preview: 16px; Telemetry instrument: 5px; Pulse field: 26px.
- Body: DM Sans, with system sans-serif fallback. Headings: Manrope, with DM Sans fallback. Technical figures use tabular numerals.
- Body copy: 15-18px. Section headings: clamp(36px, 3.8vw, 52px). Hero display: clamp(48px, 5.65vw, 80px), adjusted per direction and viewport.
- Shared action blue: `#435de5`; navy: `#172131`; healthy: `#3b9875`; warning: `#ad6535`.
- Telemetry paper: `#f2eee5`; instrument: `#1d3038`; measured trace: `#e38451`.
- Pulse field: `#3e52ca`; map center: warm paper `#f6f2e7`.

## Motion

- Controls press in 80ms and return with the existing 520ms spring.
- Visible sample panels play their illustrative data automatically. Rack and journal steps last 2.2 seconds; the chart advances one reading every 180ms. Manual selection pauses playback. Offscreen panels and background tabs suspend it, and reduced motion starts paused.
- Rack meters fill to the selected values. The journal highlights the next timestamp. The instrument draws a staggered trace and highlights the selected sample.
- Sections remain visible without JavaScript or scroll observation. No scroll reveal hides page content.
- `prefers-reduced-motion` disables animation and transitions while keeping all content visible.

## Review checklist

- Preview all three choices at 1440x900 and 390x844; inspect the first screen and the full page.
- Check that each direction changes hero composition as well as color and illustration.
- Confirm the section copy, sample-data label, visible content, keyboard focus, mobile wrapping, and reduced-motion behavior.
- Build the client and server TypeScript before handing off.
