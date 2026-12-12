// After the single-file build, put the offline edition in the project root so it can be
// opened with a double-click. WordFamily.html is the name the first version used; it is
// still written so that anyone who opens the old file keeps the progress saved for it.
import fs from 'node:fs'
const src = 'dist-single/index.html'
for (const name of ['Lexivane.html', 'WordFamily.html']) fs.copyFileSync(src, name)
console.log(`Lexivane.html written (${(fs.statSync('Lexivane.html').size / 1048576).toFixed(2)} MB), and a copy as WordFamily.html`)
