import './styles/page.scss';
import { parseOptions } from './config/options';
import { createViewer } from './viewer';

const container = document.getElementById('app');
if (!container) {
    throw new Error('#app not found');
}

createViewer(container, parseOptions(location.search));
