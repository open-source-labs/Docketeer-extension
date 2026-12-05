import React from 'react';
import { Provider } from 'react-redux';
import { createDocketeerStore } from '../../../ui/src/store';
import { render } from '@testing-library/react';
import { createDockerDesktopClient } from '@docker/extension-api-client';
export function renderDocketeer(view, preloadedState = {}) {
  const store = createDocketeerStore(preloadedState);
  return { ...render(<Provider store={store}>{view}</Provider>), store };
}

export function desktopRequest(implementation) {
  const request = jest.fn(implementation);
  createDockerDesktopClient.mockReturnValue({
    extension: { vm: { service: { request } } },
    docker: { cli: { exec: jest.fn(() => ({ close: jest.fn() })) } },
  });
  return request;
}
