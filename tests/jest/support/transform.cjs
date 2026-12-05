const { transformSync } = require('esbuild');
const { extname } = require('node:path');

module.exports = {
  process(source, filename) {
    const loader = extname(filename) === '.mjs' ? 'js' : extname(filename).slice(1);
    return transformSync(source, {
      sourcefile: filename, loader, jsx: 'automatic', format: 'cjs',
      target: 'node24', supported: { 'dynamic-import': false }, sourcemap: 'inline',
    });
  },
};
