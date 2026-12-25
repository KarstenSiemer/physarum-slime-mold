import { OutOfMemoryError } from '../engine/gpu';

/** Does work whose errors the caller handles itself: too little memory, and what follows from that. */
export async function scoped(device: GPUDevice, work: () => void): Promise<GPUError[]> {
  device.pushErrorScope('out-of-memory');
  device.pushErrorScope('validation');
  work();
  const errors = await Promise.all([device.popErrorScope(), device.popErrorScope()]);
  return errors.filter((e) => e !== null);
}

/** The errors of scoped() as one to throw; undefined without any. */
export function errorOf(errors: GPUError[]): Error | undefined {
  if (errors.some((e) => e instanceof GPUOutOfMemoryError)) return new OutOfMemoryError('No memory for the pictures.');
  return errors[0] && new Error(errors[0].message);
}
