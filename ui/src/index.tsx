import ReactDOM from 'react-dom/client';
import { HashRouter } from 'react-router';
import { Provider } from 'react-redux';
import store from './store';
import App from './App';
import BrowserAccess from './components/BrowserAccess';
import { desktopService } from './models/ddClientRequest';
import './main.css';

const mount = document.getElementById('root');
if (!mount) throw new Error('Docketeer root element missing');
const root = ReactDOM.createRoot(mount);

const application = (
  <Provider store={store}>
    <HashRouter>
      <App />
    </HashRouter>
  </Provider>
);
root.render(desktopService()?.request ? application : <BrowserAccess>{application}</BrowserAccess>);
