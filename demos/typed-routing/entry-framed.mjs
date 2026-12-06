// Each step: only the frame script. The sidecar renders the Ember app on the server.
import { frame } from '../frame.mjs'
import { DEMO } from './config.mjs'

frame(DEMO)
