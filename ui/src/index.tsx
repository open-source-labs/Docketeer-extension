import ReactDOM from 'react-dom/client';
import App from './App';
import BrowserAccess from './components/BrowserAccess';
import { desktopService } from './models/ddClientRequest';
import './main.css';

const mount = document.getElementById('root');
if (!mount) throw new Error('Docketeer root element missing');
const root = ReactDOM.createRoot(mount);

const application = <App />;
root.render(desktopService()?.request ? application : <BrowserAccess>{application}</BrowserAccess>);
