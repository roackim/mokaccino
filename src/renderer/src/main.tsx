import { render } from 'solid-js/web'
import { App } from './App'
import { revealScrollbars } from './scrollbars'
import './styles.css'

revealScrollbars()

const root = document.getElementById('root')
if (!root) throw new Error('#root is missing from index.html')
render(() => <App />, root)
