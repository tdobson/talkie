import { copy } from '@/lib/review/copy';
import { T } from '@/lib/testids';
import { render, screen } from '@/test/helpers/render';
import { Thanks } from './Thanks';

describe('Thanks', () => {
  it('thanks the reviewer by name', () => {
    render(<Thanks name="Sarah" />);
    expect(screen.getByTestId(T.thanks)).toHaveTextContent('Thanks, Sarah.');
    expect(screen.getByTestId(T.thanks)).toHaveTextContent(copy.thanks.body);
    expect(screen.getByRole('heading', { name: 'Thanks, Sarah.' })).toHaveFocus();
  });

  it('changes nothing for someone outside the team, or on the general link', () => {
    render(<Thanks name="Jo at Example Solar" />);
    expect(screen.getByTestId(T.thanks)).toHaveTextContent(copy.thanks.body);
    expect(screen.queryByTestId(T.thanksNext)).toBeNull();
    expect(screen.queryByTestId(T.thanksStopHere)).toBeNull();
    expect(screen.queryByTestId(T.thanksQueueEmpty)).toBeNull();
    expect(screen.queryByTestId(T.thanksQueueLink)).toBeNull();
  });

  it('offers a team member the next film in their queue, or to stop there', () => {
    const next = { title: 'Solar film', minutes: 3, href: '/me/next?after=roof-film' };
    render(<Thanks name="Ada Example" team next={next} />);
    const button = screen.getByTestId(T.thanksNext);
    expect(button).toHaveTextContent('Next: Solar film (3 min)');
    expect(button).toHaveAttribute('href', '/me/next?after=roof-film');
    const stop = screen.getByTestId(T.thanksStopHere);
    expect(stop).toHaveTextContent("Stop here, it'll keep");
    expect(stop).toHaveAttribute('href', '/me');
    expect(screen.queryByTestId(T.thanksQueueEmpty)).toBeNull();
  });

  it('leaves the length off a next film whose length is unknown', () => {
    const next = { title: 'Solar film', minutes: null, href: '/me/next?after=roof-film' };
    render(<Thanks name="Ada Example" team next={next} />);
    expect(screen.getByTestId(T.thanksNext)).toHaveTextContent(/^Next: Solar film$/);
  });

  it("tells a team member when that's everything in their queue", () => {
    render(<Thanks name="Ada Example" team next={null} />);
    expect(screen.getByTestId(T.thanksQueueEmpty)).toHaveTextContent(
      "That's everything in your queue."
    );
    expect(screen.getByTestId(T.thanksQueueLink)).toHaveAttribute('href', '/me');
    expect(screen.queryByTestId(T.thanksNext)).toBeNull();
  });

  it('gives a team member the way back to their queue when the next film is not known', () => {
    render(<Thanks name="Ada Example" team />);
    expect(screen.getByTestId(T.thanksQueueLink)).toHaveAttribute('href', '/me');
    expect(screen.getByTestId(T.thanksQueueLink)).toHaveTextContent(copy.thanks.queueLink);
    expect(screen.queryByTestId(T.thanksQueueEmpty)).toBeNull();
    expect(screen.queryByTestId(T.thanksNext)).toBeNull();
  });
});
