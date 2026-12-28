import '@fontsource-variable/jetbrains-mono/wght.css';
import './styles/app.css';
import { render } from 'preact';
import { App } from './app/App';
import { unseenWork, workUnseen } from './automation/desktop';
import { errorMessage } from './lib/errors';
import { notify } from './ui/toast';

// Surface anything unexpected instead of failing silently.
addEventListener('unhandledrejection', (event) => {
  notify(`Unexpected error: ${errorMessage(event.reason)}`, 'error');
});

const root = document.getElementById('app');
// Started to work with no window (`nurbs-studio run`, `serve --headless`), the desktop app draws none.
void unseenWork().then((work) => {
  if (work) return workUnseen(work);
  if (root) render(<App />, root);
});
