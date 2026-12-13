SOLYIELD AI HACKATHON | CHALLENGE 2 | PUBLIC PRACTICE KIT
All scenarios and data are fictional. No real customer or SolYield information is included.
Read the participant brief and Domain & Practice Guide first.

1. asr/practice_scripts.json: 15 read-aloud scripts. Record consenting speakers locally; do not feed the reference transcript or answer keys into the engine. The reference transcript is the intended script; correct it if the speaker deviates. recording_manifest_template.csv records metadata. No human or synthetic recordings are included. Use appropriately licensed public accent audio or consented recordings. Do not record from a roof or near live electrical equipment.
2. tts/practice_texts.json: 12 independent written inputs with illustrative spoken forms. Feed only text and optional domain; the example spoken form and checks are evaluation references, not inference inputs.
3. domain/glossary.json: 30 terms and definitions. pronunciation_seed.json is an editable starter dictionary. normalization_cases.json supplies 18 tests, not a lookup table for a solution.
4. mock_agent/scenarios.json: three optional-to-choose two-turn scenarios for the required simple integration demo. Use a selected scenario or simple local adapter; no AI reasoning required. Only the mock agent may return predefined answers. ASR/TTS must generate live outputs on unseen inputs.
5. evaluation/: blank model manifest and benchmark report. Null means not measured; do not fabricate results. Compare baseline and customized outputs on identical inputs and hardware. Use a separate hidden test set for final judging.

These are public practice resources, not the full judging benchmark. No model weights or verified mobile builds included. Recordings and model downloads must be prepared separately. No network inference is permitted.
