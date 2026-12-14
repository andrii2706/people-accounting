/**
 * The service worker (public/sw.js) is a plain script, not part of the application bundle; the tests import it
 * as text (`with { loader: 'text' }`) and run it in a fake worker scope.
 */
declare module '*/public/sw.js' {
  const source: string;
  export default source;
}
