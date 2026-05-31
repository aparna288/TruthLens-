# TruthLens

TruthLens is a clean, tech-forward AI web app for detecting fake news and analyzing credibility.

## Features

- Classifies news as **Real**, **Fake**, or **Suspicious**
- Displays a **credibility score** and **source reliability**
- Provides **transparent reasoning** for each verdict
- Designed to feel trustworthy, futuristic, and easy to use

## Run locally

### Python backend + HTML/CSS frontend

1. Create a virtual environment and install the Python dependencies:

   ```bash
   cd backend
   python3 -m venv .venv
   source .venv/bin/activate
   pip install -r requirements.txt
   ```

2. Start the backend server:

   ```bash
   python app.py
   ```

3. Open the web app in your browser:

   ```bash
   http://127.0.0.1:8000
   ```

### Optional React app

The workspace also contains a separate React frontend in the root `src/` folder if you want a React implementation.

## Browser extension

A browser extension version is available in the `extension/` folder.

The extension works on both news pages and WhatsApp Web, extracting message or article text and analyzing it for credibility.

To use it:

1. Open Chrome, Edge, or a Chromium-based browser.
2. Go to `chrome://extensions` and enable Developer mode.
3. Click "Load unpacked" and select the `extension/` directory.
4. Open a news page or WhatsApp Web chat, then click the TruthLens extension icon.

The popup automatically extracts text from the current tab and displays:

- Real / Fake / Suspicious classification
- Credibility score
- Source reliability
- Clear reasoning for the decision

## Notes

This project uses a simple heuristics-driven analyzer in `src/lib/analyzer.ts` and a source score map in `src/lib/sourceReliability.ts`. It is designed as a starting point for a multi-layer truth assessment interface.
