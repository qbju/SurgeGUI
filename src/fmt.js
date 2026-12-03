import * as prettier from 'prettier/standalone';
import html from 'prettier/plugins/html';
import postcss from 'prettier/plugins/postcss';
import babel from 'prettier/plugins/babel';
import estree from 'prettier/plugins/estree';
import markdown from 'prettier/plugins/markdown';
import yaml from 'prettier/plugins/yaml';
import ts from 'prettier/plugins/typescript';
const P = [
  [/\.(html?|vue)$/i, 'html'], [/\.css$/i, 'css'], [/\.scss$/i, 'scss'], [/\.less$/i, 'less'],
  [/\.(m?js|cjs|jsx)$/i, 'babel'], [/\.tsx?$/i, 'typescript'], [/\.(json|webmanifest|map)$/i, 'json'],
  [/\.md$/i, 'markdown'], [/\.ya?ml$/i, 'yaml'], [/\.svg$/i, 'html'],
];
window.sgFmt = {
  parser: p => (P.find(([r]) => r.test(p)) || [])[1] || null,
  format: (code, parser) => prettier.format(code, { parser, plugins: [html, postcss, babel, estree, markdown, yaml, ts], printWidth: 100, singleQuote: false }),
};
