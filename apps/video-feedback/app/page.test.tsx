import HomePage from './page';

const redirect = vi.hoisted(() =>
  vi.fn((_url: string) => {
    throw new Error('NEXT_REDIRECT');
  })
);
vi.mock('next/navigation', () => ({ redirect: (url: string) => redirect(url) }));

test('the home page sends people to their queue at /me', () => {
  expect(() => HomePage()).toThrow('NEXT_REDIRECT');
  expect(redirect).toHaveBeenCalledWith('/me');
});
