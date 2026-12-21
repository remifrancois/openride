import { expect, test } from './fixtures';

test('a secure page without Bluetooth or USB explains browser support', async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperties(navigator, { bluetooth: { value: undefined }, usb: { value: undefined } });
  });
  await page.goto('/devices');
  await page.getByRole('button', { name: 'Add a device' }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByRole('button', { name: /^Smart trainer/ })).toBeDisabled();
  await expect(dialog.getByText(/This browser has no Web Bluetooth or WebUSB access/)).toBeVisible();
  await expect(dialog.getByText(/Pairing requires a secure page/)).toHaveCount(0);
});

test('pair a simulated FTMS trainer, read telemetry, control the load and disconnect', async ({ page }) => {
  const commands: number[][] = [];
  await page.exposeFunction('recordCommand', (bytes: number[]) => commands.push(bytes));
  await page.addInitScript(() => {
    // Replace only the Web Bluetooth boundary. The actual plugin and FTMS codec run in the page.
    const view = (...bytes: number[]) => new DataView(Uint8Array.from(bytes).buffer);
    class Characteristic extends EventTarget {
      value?: DataView;
      async startNotifications() { return this; }
      async readValue() { return view(0x82, 0x40, 0, 0, 0, 0x20, 0, 0); }
      async writeValueWithResponse(bytes: Uint8Array) {
        const { recordCommand } = window as Window & { recordCommand?: (data: number[]) => Promise<void> };
        if (!recordCommand) throw new Error('No FTMS command recorder');
        await recordCommand(Array.from(bytes));
        this.emit(0x80, bytes[0], 1);
      }
      emit(...bytes: number[]) {
        this.value = view(...bytes);
        this.dispatchEvent(new Event('characteristicvaluechanged'));
      }
    }
    const bike = new Characteristic(), control = new Characteristic();
    let interval = 0;
    const gatt = {
      connected: false,
      async connect() {
        this.connected = true;
        interval = window.setInterval(() => bike.emit(0x45, 0, 180, 0, 230, 0), 200);
        return this;
      },
      disconnect() {
        this.connected = false;
        clearInterval(interval);
        device.dispatchEvent(new Event('gattserverdisconnected'));
      },
      async getPrimaryService(uuid: number) {
        if (uuid !== 0x1826) throw new Error('Expected FTMS service');
        return { getCharacteristic: async (id: number) => {
          if (id === 0x2ad2) return bike;
          if (id === 0x2ad9) return control;
          if (id === 0x2ada || id === 0x2acc) return new Characteristic();
          throw new Error('Unsupported characteristic');
        } };
      },
    };
    const device = Object.assign(new EventTarget(), { id: 'test-bike', name: 'Virtual FTMS', gatt });
    Object.defineProperty(navigator, 'bluetooth', { value: { requestDevice: async () => device } });
  });
  await page.goto('/devices');
  const status = page.locator('#trainer-status');
  const button = (name: string) => page.getByRole('button', { name, exact: true });
  await button('Connect my devices').click();
  await page.getByRole('button', { name: /^Smart trainer/ }).click();
  await expect(status).toHaveText('Trainer connected · Virtual FTMS');
  await button('Done').click();
  await expect(page.getByText('230 W · 90 rpm')).toBeVisible();
  await page.getByRole('link', { name: 'Ride', exact: true }).click();
  await button('Start ride').click();
  await expect.poll(() => commands.map(c => c[0])).toContain(0x11);
  expect(commands[0]).toEqual([0]);
  await button('Pause').click();
  await expect.poll(() => commands.at(-1)).toEqual([8, 1]);
  await page.getByRole('link', { name: 'Devices', exact: true }).click();
  await button('Disconnect').click();
  await expect(status).toHaveText('Trainer disconnected');
  await expect(page.getByText('No devices connected')).toBeVisible();
});
