// As únicas vozes pt-BR que o Kokoro tem (VOICES.md do Kokoro-82M).
export const PT_BR_VOICES = [
  { id: 'pm_santa', name: 'Santa (masculino)' },
  { id: 'pm_alex', name: 'Alex (masculino)' },
  { id: 'pf_dora', name: 'Dora (feminino)' },
];

/** A voz salva, ou undefined (= a do config.toml) se vazia ou de uma versão que listava vozes inexistentes. */
export const savedVoice = (id: string) => PT_BR_VOICES.find((v) => v.id === id)?.id;
