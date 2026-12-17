import { RefreshDto } from './refresh.dto';

describe('RefreshDto empty downstream payload handling (#1175)', () => {
  it('constructs safely with an empty payload object', () => {
    const dto = Object.assign(new RefreshDto(), {});
    expect(dto).toBeInstanceOf(RefreshDto);
  });
});
