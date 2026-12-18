import { ChangeDetectionStrategy, Component, ElementRef, PLATFORM_ID, computed, inject, signal, viewChild } from '@angular/core';
import { isPlatformBrowser } from '@angular/common';
import { RouterLink } from '@angular/router';
import { ConsentService } from '../core/consent';
import { ContactPrefill } from '../core/contact-prefill';
import { DiagnosisAnswers, diagnose, diagnosisMessage } from '../core/diagnosis';
import { whatsappLink } from '../core/site.config';
import { DIAGNOSIS_QUESTIONS, DIAGNOSIS_SECTION, DiagnosisChoice, SOLUTIONS } from '../data/diagnosis';

/** "Diagnóstico gratis en 1 minuto": one question at a time, then a recommendation and a WhatsApp message with the answers. */
@Component({
  selector: 'app-diagnosis',
  imports: [RouterLink],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './diagnosis.html',
})
export class Diagnosis {
  private readonly consent = inject(ConsentService);
  private readonly prefill = inject(ContactPrefill);
  private readonly isBrowser = isPlatformBrowser(inject(PLATFORM_ID));
  private readonly stepHeading = viewChild<ElementRef<HTMLElement>>('stepHeading');

  readonly copy = DIAGNOSIS_SECTION;
  readonly questions = DIAGNOSIS_QUESTIONS;
  readonly step = signal(0);
  readonly answers = signal<DiagnosisAnswers>({});
  readonly done = computed(() => this.step() >= this.questions.length);
  readonly question = computed(() => this.questions[Math.min(this.step(), this.questions.length - 1)]);
  readonly result = computed(() => diagnose(this.answers()));
  readonly primary = computed(() => SOLUTIONS[this.result().primary]);
  readonly secondary = computed(() => {
    const id = this.result().secondary;
    return id ? SOLUTIONS[id] : null;
  });
  private readonly recommendationText = computed(() => [this.primary().title, this.secondary()?.title].filter(Boolean).join(' y '));
  readonly message = computed(() => diagnosisMessage(this.answers(), this.recommendationText()));
  readonly whatsappHref = computed(() => whatsappLink(this.message()));

  isChosen(choice: DiagnosisChoice): boolean {
    return this.answers()[this.question().id] === choice.id;
  }

  choose(choice: DiagnosisChoice): void {
    const q = this.question();
    this.answers.update((a) => ({ ...a, [q.id]: choice.id }));
    this.step.update((s) => s + 1);
    if (this.done()) {
      const a = this.answers();
      this.consent.track('diagnosis_complete', { need: this.result().primary, business: a.business ?? '', size: a.size ?? '', urgency: a.urgency ?? '' });
    }
    this.focusHeading();
  }

  back(): void {
    this.step.update((s) => Math.max(0, s - 1));
    this.focusHeading();
  }

  restart(): void {
    this.answers.set({});
    this.step.set(0);
    this.focusHeading();
  }

  /** "Prefiero que me escriban": the link goes to #contacto; this preselects the service and writes the summary. */
  toForm(): void {
    this.prefill.apply(this.primary().service, this.message());
  }

  /** Moves focus to the new question (or the result) so keyboard and screen-reader users follow the change. */
  private focusHeading(): void {
    if (!this.isBrowser) return;
    setTimeout(() => this.stepHeading()?.nativeElement.focus());
  }
}
