import { ChangeDetectionStrategy, Component } from '@angular/core';
import { RouterLink } from '@angular/router';
import { ARTICLES } from '../data/articles';
import { JORNADA_2027_INTRO, JORNADA_2027_NOTE, JORNADA_2027_SECTIONS, JORNADA_2027_SOURCES } from '../data/articles/registro-jornada-2027';
import { JORNADA_CTA } from '../data/jornada';

/** Article: "Registro electrónico de jornada laboral: qué cambia el 1 de enero de 2027". Static text, links to /jornada. */
@Component({
  selector: 'app-article-jornada-2027',
  imports: [RouterLink],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './article-jornada-2027.html',
})
export class ArticleJornada2027 {
  readonly meta = ARTICLES['registro-electronico-de-jornada-laboral-2027'];
  readonly intro = JORNADA_2027_INTRO;
  readonly sections = JORNADA_2027_SECTIONS;
  readonly note = JORNADA_2027_NOTE;
  readonly sources = JORNADA_2027_SOURCES;
  readonly cta = JORNADA_CTA;
}
