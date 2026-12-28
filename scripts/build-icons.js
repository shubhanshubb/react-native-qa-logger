// Turns assets/icons/*.svg into src/icons.ts. Run `npm run icons` after
// changing an SVG. The icons are bundled as tintable images, so apps don't
// need react-native-svg.
const fs = require('fs');
const path = require('path');
const { Resvg } = require('@resvg/resvg-js');

const SIZE = 96; // sharp up to 24pt on a 4x screen
const dir = path.join(__dirname, '../assets/icons');

const lines = fs
  .readdirSync(dir)
  .filter(file => file.endsWith('.svg'))
  .sort()
  .map(file => {
    const svg = fs.readFileSync(path.join(dir, file), 'utf8');
    const png = new Resvg(svg, { fitTo: { mode: 'width', value: SIZE } }).render().asPng();
    return `  ${path.basename(file, '.svg')}: '${png.toString('base64')}',`;
  });

fs.writeFileSync(
  path.join(__dirname, '../src/icons.ts'),
  `// Generated from assets/icons by scripts/build-icons.js. Do not edit.
export const ICONS = {
${lines.join('\n')}
} as const;

export type IconName = keyof typeof ICONS;
`
);
console.log(`Built ${lines.length} icons`);
