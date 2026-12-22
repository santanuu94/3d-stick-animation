# Automated YouTube Shorts Pipeline

## 1. Agents (Defined in This Workspace)
1. **shorts-strategist** — Researches viral topics & writes 30–90s Hinglish scripts (`youtube-shorts-strategist`).
2. **voice-producer** — Generates Hindi TTS with Kokoro (`lang_code='h'`) and cleans/normalizes audio to `-14 LUFS` (`voice-cleanup`).
3. **video-animator** — Builds & renders 1080×1920 3D stick-figure Shorts with Roman Hindi captions & SFX (`ricks-clips`).
4. **video-reviewer** — Verifies `ffprobe` streams, `-14 LUFS` audio, `ricks-clips` stability/sync gates, and returns upload metadata.

## 2. Local Scripts
- `pipeline/trim.py` — Pause trimming (`-50 dB` threshold, pauses ≥ 0.3s shortened to 0.22s, 15ms fades).
- `pipeline/voice_pipeline.py` — Runs Kokoro Hindi TTS + `trim.py` + `ffmpeg` `-14 LUFS` normalization.
- `pipeline/trigger_zapier.py` — Sends reviewed video URL & metadata to the published Zapier webhook.

## 3. Zapier Workflow (`YouTube Shorts Auto-Publisher`)
- **Workflow ID:** `01a299c9-e9fa-75b3-9420-ecf3d29e97e6`
- **Editor:** https://zapier.com/workflow/01a299c9-e9fa-75b3-9420-ecf3d29e97e6
- **Webhook URL:** `https://hooks.zapier.com/hooks/catch/29892246/iMGYveMyeOtE7wf4/`
- **Action:** Uploads video to connected YouTube channel (`default_language: "hi"`, `privacy_status: "private"` by default) only when `reviewPassed === true`.
