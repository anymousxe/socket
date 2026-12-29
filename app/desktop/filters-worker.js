// Turning the lists into something fast to ask takes a second or two of hard work: not on the thread that runs the window.
import { FiltersEngine } from '@ghostery/adblocker';
import { parentPort, workerData } from 'node:worker_threads';

const bytes = FiltersEngine.parse(workerData.text, workerData.options).serialize();
parentPort.postMessage(bytes);
