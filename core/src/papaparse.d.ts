/** The one call we make. Papa Parse ships no types of its own. */
declare module 'papaparse' {
  interface Config {
    delimiter: string
    newline: '\n'
    preview: number
  }
  const Papa: { parse(text: string, config: Config): { data: string[][]; errors: { type: string }[] } }
  export default Papa
}
