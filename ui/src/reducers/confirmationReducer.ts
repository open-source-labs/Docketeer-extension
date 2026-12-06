import { createSlice, nanoid, type PayloadAction } from '@reduxjs/toolkit';
import type { AppDispatch, RootState } from '../store';
import { ContainerService } from '../models/docker/ContainerService';
import { ImageService } from '../models/docker/ImageService';
import { NetworkService, SystemService } from '../models/docker/NetworkService';
import { createAlert } from './alertReducer';
import { fetchRunningContainers, fetchStoppedContainers, removeContainer } from './containerReducer';
import { deleteImage, fetchImages } from './imageReducer';
import { fetchNetworkAndContainer } from './networkReducer';
import { VolumeService } from '../models/docker/VolumeService';
import { fetchAllContainersOnVolumes, removeVolume, volumeCanBeRemoved } from './volumeReducer';

type Confirmation =
  | { kind: 'container'; action: 'run' | 'stop' | 'remove'; id: string; name: string }
  | { kind: 'image'; action: 'run' | 'remove'; id: string; repository: string; tag: string }
  | { kind: 'volume' | 'network'; action: 'remove'; id: string; name: string }
  | { kind: 'prune'; scope: 'system' | 'networks' };

function operationKey(target: Confirmation) {
  if (target.kind === 'prune') return 'prune';
  const resource = target.kind === 'image' && target.action === 'run'
    ? `${target.repository}:${target.tag}` : target.id;
  return `${target.kind}/${target.action}/${resource}`;
}

function describe(target: Confirmation) {
  if (target.kind === 'prune') return target.scope === 'system' ? 'clean up the system' : 'prune unused networks';
  if (target.kind === 'image') return `${target.action} ${target.repository}:${target.tag}`;
  if (target.kind === 'network' || target.kind === 'volume') return `remove ${target.kind} ${target.name}`;
  return `${target.action} ${target.name}`;
}

export function confirmationMessage(target: Confirmation) {
  if (target.kind === 'prune') {
    return target.scope === 'system'
      ? 'Remove stopped containers, unused networks, dangling images and unused build cache? Docker preserves volumes.'
      : 'Remove all unused networks? Docker preserves built-in networks and networks attached to containers.';
  }
  if (target.kind === 'image' && target.action === 'remove') {
    const shortId = target.id.replace(/^sha256:/, '').slice(0, 12);
    return `Are you sure you want to ${describe(target)} (${shortId})? Docker removes this image and all of its local tags.`;
  }
  if (target.kind === 'volume') {
    return `Permanently remove volume ${target.name} and its stored data?`;
  }
  if (target.kind === 'network') {
    return `Remove network ${target.name} (${target.id})?`;
  }
  return `Are you sure you want to ${describe(target)}?`;
}

interface ConfirmationState {
  prompt: { id: string; target: Confirmation } | null;
  pending: string[];
}

const initialState: ConfirmationState = { prompt: null, pending: [] };

const confirmations = createSlice({
  name: 'confirmations',
  initialState,
  reducers: {
    requestConfirmation: {
      prepare(target: Confirmation) { return { payload: { id: nanoid(), target } }; },
      reducer(state, { payload }: PayloadAction<NonNullable<ConfirmationState['prompt']>>) {
        if (!state.prompt && !state.pending.includes(operationKey(payload.target))) state.prompt = payload;
      },
    },
    dismissConfirmation(state) { state.prompt = null; },
    operationStarted(state, { payload }: PayloadAction<string>) {
      state.prompt = null;
      state.pending.push(payload);
    },
    operationFinished(state, { payload }: PayloadAction<string>) {
      state.pending = state.pending.filter(key => key !== payload);
    },
  },
});

export const { requestConfirmation, dismissConfirmation } = confirmations.actions;
const { operationStarted, operationFinished } = confirmations.actions;
export default confirmations.reducer;

type Answer = 'deny' | 'accept';

async function mutate(target: Confirmation) {
  switch (target.kind) {
    case 'prune':
      return target.scope === 'system' ? SystemService.pruneSystem() : NetworkService.pruneNetwork();
    case 'volume': return VolumeService.removeVolume(target.id);
    case 'network': return NetworkService.deleteNetwork(target.id);
    case 'image':
      return target.action === 'run'
        ? ImageService.runImage(target.repository, target.tag) : ImageService.removeImage(target.id);
    case 'container':
      if (target.action === 'run') return ContainerService.runContainer(target.id);
      if (target.action === 'stop') return ContainerService.stopContainer(target.id);
      return ContainerService.removeContainer(target.id);
  }
}

async function updateInventory(target: Confirmation, dispatch: AppDispatch, state: RootState) {
  const reads: Promise<unknown>[] = [];
  if (target.kind === 'container') {
    if (target.action === 'remove') dispatch(removeContainer(target.id));
    reads.push(dispatch(fetchRunningContainers()).unwrap(), dispatch(fetchStoppedContainers()).unwrap());
  } else if (target.kind === 'image') {
    if (target.action === 'remove') dispatch(deleteImage(target.id));
    else reads.push(dispatch(fetchImages('prune')).unwrap());
  } else if (target.kind === 'volume') {
    dispatch(removeVolume(target.id));
  } else if (target.kind === 'network') {
    reads.push(dispatch(fetchNetworkAndContainer()).unwrap());
  } else if (target.kind === 'prune') {
    // Refresh lists that could have lost resources, including reads started before Docker acknowledged
    // the prune. Inspect live store state here since the user can navigate while Docker is working.
    if (state.networks.networkContainerList.length || state.networks.requestId) {
      reads.push(dispatch(fetchNetworkAndContainer()).unwrap());
    }
    if (target.scope === 'system') {
      if (state.containers.stoppedList.length || state.containers.stoppedRequest) {
        reads.push(dispatch(fetchStoppedContainers()).unwrap());
      }
      if (state.images.imagesList.length || state.images.inventoryRequest) {
        reads.push(dispatch(fetchImages('prune')).unwrap());
      }
      // System prune leaves volumes intact but may remove their stopped container members.
      if (state.volumes.inventoryRequest || state.volumes.inventory.some(volume => volume.containers.length)) {
        reads.push(dispatch(fetchAllContainersOnVolumes()).unwrap());
      }
    }
  }
  const results = await Promise.allSettled(reads);
  if (results.some(read => read.status === 'rejected')) throw new Error('Inventory refresh failed');
}

export function answerConfirmation(id: string, answer: Answer) {
  return async (dispatch: AppDispatch, getState: () => RootState) => {
    const prompt = getState().confirmations.prompt;
    if (prompt?.id !== id) return;
    const { target } = prompt;
    if (answer === 'deny') {
      dispatch(dismissConfirmation());
      dispatch(createAlert(`The request to ${describe(target)} has been cancelled.`, target.kind === 'container' ? 5 : 2, 'warning'));
      return;
    }
    if (answer !== 'accept') return;
    if (target.kind === 'volume' && !volumeCanBeRemoved(getState().volumes, target.id)) {
      dispatch(dismissConfirmation());
      dispatch(createAlert('Volume usage changed or is unavailable. Check the Volumes page before retrying.', 5, 'warning'));
      return;
    }
    const key = operationKey(target);
    const description = describe(target);
    // Consume this specific prompt before starting I/O. Repeats stay blocked through the refresh.
    dispatch(operationStarted(key));
    const pendingMessage = target.kind === 'image' && target.action === 'run'
      ? `Starting container ${target.repository.split('/').pop()}…`
      : `Request to ${description} in progress…`;
    dispatch(createAlert(pendingMessage, 0, 'info'));
    try {
      if (!await mutate(target)) throw new Error();
      const started = target.kind === 'image' && target.action === 'run';
      if (started) dispatch(createAlert(`Started container ${target.repository.split('/').pop()}.`, 5, 'success'));
      try {
        await updateInventory(target, dispatch, getState());
        if (!started) dispatch(createAlert(`Completed request to ${description}.`, 5, 'success'));
      } catch {
        dispatch(createAlert(`Completed request to ${description}, but inventory could not be refreshed.`, 5, 'warning'));
      }
    } catch {
      let detail = 'Check Docker before retrying.';
      if (target.kind === 'volume') {
        const members = await VolumeService.getContainersOnVolume(target.id).catch(() => null);
        if (members?.length) {
          detail = `Volume in use by ${members.map(container => container.Names).join(', ')}. Stopped containers also retain their volumes.`;
        }
        if (!members || members.length) await dispatch(fetchAllContainersOnVolumes());
      }
      if (target.kind === 'image' && target.action === 'remove') {
        const running = await ContainerService.getRunningContainers().catch(() => []);
        const names = running.filter(container => container.Image === target.id ||
          container.Image === `${target.repository}:${target.tag}` ||
          (target.tag === 'latest' && container.Image === target.repository)).map(container => container.Names);
        detail = names.length ? `Running containers reference this image: ${names.join(', ')}. Stop them in Containers before retrying removal.`
          : 'Check Containers for a running container using this image.';
      }
      dispatch(createAlert(`Could not ${description}. ${detail}`, target.kind === 'image' ? 0 : 5, 'error'));
    } finally {
      dispatch(operationFinished(key));
    }
  };
}
