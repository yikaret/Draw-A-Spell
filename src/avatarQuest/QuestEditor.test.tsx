import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { QuestEditor } from './QuestEditor';
import { createQuestDraftMap, createQuestProject, type QuestProject } from './questProject';

function renderEditor(projects: QuestProject[]) {
  return renderToStaticMarkup(
    <QuestEditor projects={projects} cardCatalog={[{ name: 'Watchtower', kind: 'Site' }]}
      onSave={() => true} onImportRealm={() => null} onPlay={() => {}} onClose={() => {}} />,
  );
}

describe('Avatar’s Quest Editor', () => {
  it('opens with an editable 10×10 draft and the starting tile selected', () => {
    const markup = renderEditor([]);
    expect(markup).toContain('Avatar’s Quest Editor');
    expect(markup.match(/data-coordinate=/g)).toHaveLength(100);
    expect(markup).toContain('aria-label="Tile 91, Road, Start, Revive"');
    expect(markup).toContain('Make enterable');
    expect(markup).toContain('Save draft');
    expect(markup).toContain('Play quest');
    expect(markup).toContain('Import saved Realm');
    expect(markup).toContain('<option value="Watchtower">');
  });

  it('restores a linked interior as an editable map', () => {
    const project = createQuestProject();
    const cellar = createQuestDraftMap('cellar', 'Cellar');
    project.name = 'Lost Key';
    project.interiors.push(cellar);
    project.entrances.push({ ...project.overworld.start, interiorId: cellar.id });

    const markup = renderEditor([project]);
    expect(markup).toContain('Lost Key');
    expect(markup).toContain('aria-label="Tile 91, Road, Start, Revive, Entrance"');
    expect(markup).toContain('Edit interior');
    expect(markup).toContain('Unlink entrance');
    expect(markup).toContain('<option value="cellar"');
  });
});
