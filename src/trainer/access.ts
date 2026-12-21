/** Use the browser's secure-context decision, including the HTTP loopback exception. */
export function insecureDeviceContext() {
  return typeof window !== 'undefined' && window.isSecureContext === false;
}

export function accessIssue(bluetooth: boolean, usb: boolean): string | undefined {
  if (insecureDeviceContext()) return 'Pairing requires a secure page. Use HTTPS or open OpenRide on localhost on this computer.';
  if (!bluetooth && !usb) {
    return 'This browser has no Web Bluetooth or WebUSB access. Open this address in desktop Chrome or Edge to pair devices.';
  }
  if (!bluetooth) return 'Web Bluetooth is unavailable in this browser. Try desktop Chrome or Edge for Bluetooth pairing.';
  if (!usb) return 'WebUSB is unavailable in this browser. For ANT+, use a USB stick with desktop Chrome or Edge.';
}
