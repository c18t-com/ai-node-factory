# Git : trunk-based

- `main` est la seule branche permanente, toujours livrable. Pas de `develop`, `release/*` ni `hotfix/*`.
- Pas de commit direct sur `main` : tout changement passe par une branche `<type>/<slug>` créée depuis `main` (`feat/`, `fix/`, `docs/`, `refactor/`, `chore/`).
- Une branche porte un seul sujet et vit deux jours au plus. Un sujet plus long se découpe en plusieurs branches livrables.
- Mettre une branche à jour par rebase sur `main`, jamais en y fusionnant `main`.
- Une branche entre dans `main` par une PR à jour de `main`, en squash merge, puis elle est supprimée.
- Le titre de la PR devient le message du commit : Conventional Commits, en anglais (`feat: …`, `fix: …`).
- Après un clone, lancer `mise run hooks` : les hooks git refusent les commits et les push sur `main`.
