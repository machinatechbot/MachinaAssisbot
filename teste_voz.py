from openjarvis.speech.kokoro_tts import KokoroTTSBackend
b = KokoroTTSBackend()
for v in ("pm_alex", "pm_santa", "pf_dora"):
    r = b.synthesize("Olá, Djeyms! Eu sou o Machina, seu assistente pessoal.", voice_id=v)
    open(f"voz_{v}.wav", "wb").write(r.audio)
    print(v, "ok", round(r.duration_seconds, 1), "s")
