# 🎯 SlingshotPDF

A gamified, physics-based PDF-to-Word (`.docx`) converter inspired by *Angry Birds*—load your PDF into the wooden slingshot, aim across a breezy daytime sky, smash through destructible wood, ice, and stone fortresses, and automatically download your converted Word document on impact.

🔗 **Live Demo:** https://nikhilrautt1.github.io/slingshot-pdf/

---

## ✨ Key Features

- **🏹 Interactive Slingshot Physics:** Pull-back elastic slingshot mechanics with real-time parabolic trajectory prediction, gravity simulation, and mouse + mobile touch support.
- **🏰 Destructible Fortress Presets:** Randomized multi-material structures (wood planks, translucent ice pillars, and stone blocks) guarding the target "Document" crate on every upload.
- **📄 100% Client-Side Conversion & Auto-Download:** Uses `PDF.js` and `docx` directly in the browser to extract text and automatically download a `.docx` file the moment the projectile hits the target—no server uploads required.
- **🎨 Custom HTML5 Canvas Art & Animations:** Features a custom vector Red bird character, wooden Y-fork slingshot, drifting parallax clouds, distant birds, and wind-animated foreground grass.
- **📱 Fully Responsive:** High-DPI dynamic canvas scaling calibrated for desktop, tablet, and mobile viewports.

---

## 🛠️ Tech Stack

- **Frontend & Rendering:** HTML5 Canvas, CSS3, Vanilla JavaScript (ES6+)
- **Document Processing:** PDF.js, `docx` (Client-side `.docx` generation)
- **Audio & Physics:** Custom 2D projectile/collision engine & Web Audio API

---

## 📁 Project Structure

```text
slingshot-pdf/
├── index.html          # App shell, header bar, canvas container, and hidden file input
├── style.css           # Responsive layout, header blur, download button, and daytime miss toast
├── game.js             # Physics engine, vector canvas art, fortress presets, audio, and PDF-to-DOCX logic
└── 84cf01438a4a.jpg    # Daytime sky & grassy landscape background asset
```

---

## 🚀 How to Run Locally

1. **Clone the repository:**
   ```bash
   git clone https://github.com/nikhilrautt1/slingshot-pdf.git
   cd slingshot-pdf
   ```
2. **Start a local static server** (recommended so browser file/canvas APIs load cleanly):
   ```bash
   # Using Python
   python -m http.server 8000

   # Or using Node.js
   npx serve .
   ```
   *(You can also open `index.html` directly in a modern browser.)*
3. **Convert a PDF:**
   - Click or drag-and-drop a `.pdf` file onto the **"Insert PDF"** wooden platform on the left.
   - Drag back from the PDF projectile in the slingshot to aim.
   - Release to launch—smash through the fortress into the **"Document"** crate to automatically download your `.docx` file.

---

## 👤 Author

Built by **Nikhil Raut** ([@nikhilrautt1](https://github.com/nikhilrautt1) on GitHub — https://github.com/nikhilrautt1).
