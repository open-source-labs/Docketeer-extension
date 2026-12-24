import React from 'react';
import { StoreContext } from '../../../ui/src/state/hooks';
import { createDocketeerStore } from '../../../ui/src/store';
import { render } from '@testing-library/react';
import { createDockerDesktopClient } from '@docker/extension-api-client';
export function renderDocketeer(view, preloadedState = {}) {
  const store = createDocketeerStore(preloadedState);
  return { ...render(<StoreContext.Provider value={store}>{view}</StoreContext.Provider>), store };
}

export function desktopRequest(implementation) {
  const request = jest.fn(implementation);
  createDockerDesktopClient.mockReturnValue({
    extension: { vm: { service: { request } } },
    docker: { cli: { exec: jest.fn(() => ({ close: jest.fn() })) } },
  });
  return request;
}
