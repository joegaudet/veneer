// Step 1 and step 5: only the frame script. In step 5 the form of the server render posts with
// no Ember in the browser.
import { frame } from '../frame.mjs'
import { DEMO } from './config.mjs'

frame(DEMO)
