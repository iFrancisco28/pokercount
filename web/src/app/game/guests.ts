import { ActionSheetController } from '@ionic/angular';
import { TranslocoService } from '@jsverse/transloco';
import { ApiClient, PersonDto, TricountDto } from '../api/api-client';
import { Ui } from '../core/ui.service';

/**
 * Trae a un invitado: alguno de los que ya vinieron otro día o uno nuevo, solo con el nombre.
 * Devuelve el grupo al día y quién es, o null si se cancela.
 */
export async function pickGuest(
  deps: { api: ApiClient; ui: Ui; i18n: TranslocoService; sheets: ActionSheetController },
  tricountId: string, people: PersonDto[], playing: (id: string) => boolean,
): Promise<{ tricount?: TricountDto; id: string } | null> {
  const t = (key: string) => deps.i18n.translate(key);
  const before = people.filter((p) => p.isGuest && !p.isDeleted && !playing(p.id));
  if (before.length) {
    const sheet = await deps.sheets.create({
      header: t('people.guest'),
      subHeader: t('people.guestHint'),
      buttons: [
        ...before.map((p) => ({ text: p.name, data: p.id })),
        { text: '＋ ' + t('people.newGuest'), data: 'new' },
        { text: t('common.cancel'), role: 'cancel' },
      ],
    });
    await sheet.present();
    const { data, role } = await sheet.onDidDismiss();
    if (!data || role === 'cancel' || role === 'backdrop') return null;
    if (data !== 'new') return { id: data };
  }
  const name = (await deps.ui.prompt(t('people.newGuest'), [{ name: 'name', label: t('people.name') }], t('common.add')))?.['name']?.trim();
  if (!name) return null;
  const tricount = await deps.ui.run(deps.api.addPerson(tricountId, { name, isGuest: true }));
  const guest = tricount?.people.find((p) => !p.isDeleted && p.name.toLowerCase() === name.toLowerCase());
  return tricount && guest ? { tricount, id: guest.id } : null;
}
