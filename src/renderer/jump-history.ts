// SPDX-License-Identifier: GPL-3.0-or-later
import type { EditorDoc } from './document';
import type { Viewer } from './viewer';

interface Place { id: string; down: number }
interface Trail { back: Place[]; forward: Place[] }

/** Only intentional jumps create entries. Sample the live position when leaving,
 * so scrolling after a jump changes where Back/Forward will return you. */
export class JumpHistory {
  private trails = new WeakMap<EditorDoc, Trail>();
  private pending: Place | null = null;

  constructor(private viewer: Viewer) {
    viewer.container.addEventListener('scrollend', () => this.settled());
  }

  settled() { this.pending = null; }

  private trail() {
    const doc = this.viewer.doc;
    if (!doc) return null;
    let trail = this.trails.get(doc);
    if (!trail) {
      trail = { back: [], forward: [] };
      this.trails.set(doc, trail);
    }
    return trail;
  }

  private current(): Place | null {
    if (this.pending) return this.pending;
    const position = this.viewer.readingPlace();
    if (position === null) return null;
    const index = Math.floor(position);
    const page = this.viewer.doc?.pages[index];
    return page ? { id: page.id, down: position - index } : null;
  }

  record(destination?: Place, smooth = false) {
    const trail = this.trail();
    const from = this.current();
    if (!trail || !from) return;
    if (destination?.id === from.id && Math.abs(destination.down - from.down) < 0.001) return;
    trail.back.push(from);
    if (trail.back.length > 100) trail.back.shift();
    trail.forward.length = 0;
    // A second jump during an animation should not save an intermediate page.
    this.pending = smooth && destination ? destination : null;
    this.viewer.dispatchEvent(new Event('jumpchange'));
  }

  /** Page IDs survive reordering. Drop removed pages before exposing the stacks. */
  entries() {
    const trail = this.trail();
    if (!trail) return { back: [], forward: [] };
    const exists = (place: Place) => this.viewer.views.has(place.id);
    trail.back = trail.back.filter(exists);
    trail.forward = trail.forward.filter(exists);
    return trail;
  }

  /** Moving several steps via the menu preserves every skipped entry for the return trip. */
  move(delta: number) {
    const { back, forward } = this.entries();
    const source = delta < 0 ? back : forward;
    const opposite = delta < 0 ? forward : back;
    let place = this.current();
    if (!place || !delta || Math.abs(delta) > source.length) return;
    for (let i = 0; i < Math.abs(delta); i++) {
      opposite.push(place);
      place = source.pop()!;
    }
    this.viewer.scrollToPage(place.id, false, place.down);
    this.viewer.updateCurrentPage();
    this.viewer.dispatchEvent(new Event('jumpchange'));
  }
}
