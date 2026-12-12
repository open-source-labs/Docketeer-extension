import type { ResourceActions, RootState } from '../store';
import type { Section } from './inventory';
import { volumeCanBeRemoved } from './volume';
import { ContainerService } from '../models/docker/ContainerService';
import { ImageService } from '../models/docker/ImageService';
import { NetworkService, SystemService } from '../models/docker/NetworkService';
import { VolumeService } from '../models/docker/VolumeService';

type Confirmation =
  | { kind: 'container'; action: 'run' | 'stop' | 'remove'; id: string; name: string }
  | { kind: 'image'; action: 'run' | 'remove'; id: string; repository: string; tag: string }
  | { kind: 'volume' | 'network'; action: 'remove'; id: string; name: string }
  | { kind: 'prune'; scope: 'system' | 'networks' };

function operationKey(target: Confirmation) {
  if (target.kind === 'prune') return 'prune';
  return `${target.kind}/${target.action}/${target.id}`;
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

export const initialState: ConfirmationState = { prompt: null, pending: [] };

type Answer = 'deny' | 'accept';

async function mutate(target: Confirmation) {
  switch (target.kind) {
    case 'prune':
      return target.scope === 'system' ? SystemService.pruneSystem() : NetworkService.pruneNetwork();
    case 'volume': return VolumeService.removeVolume(target.id);
    case 'network': return NetworkService.deleteNetwork(target.id);
    case 'image':
      if (target.action === 'remove') return ImageService.removeImage(target.id);
      await ImageService.runImage(target.id, target.repository.slice(target.repository.lastIndexOf('/') + 1));
      return true;
    case 'container':
      if (target.action === 'run') return ContainerService.runContainer(target.id);
      if (target.action === 'stop') return ContainerService.stopContainer(target.id);
      return ContainerService.removeContainer(target.id);
  }
}

async function updateInventory(target: Confirmation, actions: ResourceActions, state: RootState) {
  const reads: Promise<unknown>[] = [];
  if (target.kind === 'container') {
    if (target.action === 'remove') actions.removeContainer(target.id);
    reads.push(actions.fetchRunningContainers(), actions.fetchStoppedContainers());
  } else if (target.kind === 'image') {
    if (target.action === 'remove') actions.deleteImage(target.id);
    else reads.push(actions.fetchImages());
  } else if (target.kind === 'volume') {
    actions.removeVolume(target.id);
  } else if (target.kind === 'network') {
    reads.push(actions.fetchNetworkAndContainer());
  } else if (target.kind === 'prune') {
    // Refresh lists that could have lost resources, including reads started before Docker acknowledged
    // the prune. Inspect live store state here since the user can navigate while Docker is working.
    if (state.networks.networkContainerList.length || state.networks.requestId) {
      reads.push(actions.fetchNetworkAndContainer());
    }
    if (target.scope === 'system') {
      if (state.containers.stoppedList.length || state.containers.stoppedRequest) {
        reads.push(actions.fetchStoppedContainers());
      }
      if (state.images.imagesList.length || state.images.inventoryRequest) {
        reads.push(actions.fetchImages());
      }
      // System prune leaves volumes intact but may remove their stopped container members.
      if (state.volumes.inventoryRequest || state.volumes.inventory.some(volume => volume.containers.length)) {
        reads.push(actions.fetchAllContainersOnVolumes());
      }
    }
  }
  const results = await Promise.allSettled(reads);
  if (results.some(read => read.status === 'rejected')) throw new Error('Inventory refresh failed');
}

export function confirmationActions(section: Section<ConfirmationState>, actions: ResourceActions, getState: () => RootState) {
  function requestConfirmation(target: Confirmation) {
    const state = section.get();
    if (!state.prompt && !state.pending.includes(operationKey(target))) {
      section.set({ ...state, prompt: { id: crypto.randomUUID(), target } });
    }
  }
  function dismissConfirmation() {
    if (section.get().prompt) section.set({ ...section.get(), prompt: null });
  }
  async function answerConfirmation(id: string, answer: Answer) {
    const prompt = getState().confirmations.prompt;
    if (prompt?.id !== id) return;
    const { target } = prompt;
    if (answer === 'deny') {
      dismissConfirmation();
      actions.createAlert(`The request to ${describe(target)} has been cancelled.`, target.kind === 'container' ? 5 : 2, 'warning');
      return;
    }
    if (answer !== 'accept') return;
    if (target.kind === 'volume' && !volumeCanBeRemoved(getState().volumes, target.id)) {
      dismissConfirmation();
      actions.createAlert('Volume usage changed or is unavailable. Check the Volumes page before retrying.', 5, 'warning');
      return;
    }
    const key = operationKey(target);
    const description = describe(target);
    // Consume this specific prompt before starting I/O. Repeats stay blocked through the refresh.
    section.set({ prompt: null, pending: [...section.get().pending, key] });
    const pendingMessage = target.kind === 'image' && target.action === 'run'
      ? `Starting container ${target.repository.split('/').pop()}…`
      : `Request to ${description} in progress…`;
    actions.createAlert(pendingMessage, 0, 'info');
    try {
      if (!await mutate(target)) throw new Error();
      const started = target.kind === 'image' && target.action === 'run';
      if (started) actions.createAlert(`Started container ${target.repository.split('/').pop()}.`, 5, 'success');
      try {
        await updateInventory(target, actions, getState());
        if (!started) actions.createAlert(`Completed request to ${description}.`, 5, 'success');
      } catch {
        actions.createAlert(`Completed request to ${description}, but inventory could not be refreshed.`, 5, 'warning');
      }
    } catch {
      let detail = 'Check Docker before retrying.';
      if (target.kind === 'volume') {
        const members = await VolumeService.getContainersOnVolume(target.id).catch(() => null);
        if (members?.length) {
          detail = `Volume in use by ${members.map(container => container.Names).join(', ')}. Stopped containers also retain their volumes.`;
        }
        if (!members || members.length) await actions.fetchAllContainersOnVolumes().catch(() => {});
      }
      if (target.kind === 'image' && target.action === 'remove') {
        const [running, stopped] = await Promise.all([
          ContainerService.getRunningContainers().catch(() => []),
          ContainerService.getStoppedContainers().catch(() => []),
        ]);
        const names = [...running, ...stopped].filter(container => container.ImageID ? container.ImageID === target.id :
          container.Image === target.id ||
          container.Image === `${target.repository}:${target.tag}` ||
          (target.tag === 'latest' && container.Image === target.repository)).map(container => container.Names);
        detail = names.length ? `Containers referencing this image: ${names.join(', ')}. Stopped containers also retain their images.`
          : 'If this image belongs to an installed Docker Desktop extension, manage it under Extensions → Manage.';
      }
      actions.createAlert(`Could not ${description}. ${detail}`, target.kind === 'image' ? 0 : 5, 'error');
    } finally {
      section.set({ ...section.get(), pending: section.get().pending.filter(item => item !== key) });
    }
  }
  return { requestConfirmation, dismissConfirmation, answerConfirmation };
}
