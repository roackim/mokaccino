import { render } from 'solid-js/web'
import { App } from './App'
import { failed } from './notices'
import { revealScrollbars } from './scrollbars'
import './styles.css'

revealScrollbars()
// The last net: a call to the core that nothing waits on, refused, is said rather than lost.
window.addEventListener('unhandledrejection', (event) => {
  event.preventDefault()
  failed('Something failed', event.reason)
})

const root = document.getElementById('root')
if (!root) throw new Error('#root is missing from index.html')
render(() => <App />, root)
