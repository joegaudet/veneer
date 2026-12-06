// A module for the CLI tests of the token. The body of each page is the value of the env var
// VENEER_SIDECAR_TOKEN that the app reads in the process of the sidecar.
import process from 'node:process'

export const render = async request => ({
  status: 200,
  head: '',
  body: String(process.env['VENEER_SIDECAR_TOKEN']),
  headers: {},
  state: { url: request.url, props: request.props },
})
