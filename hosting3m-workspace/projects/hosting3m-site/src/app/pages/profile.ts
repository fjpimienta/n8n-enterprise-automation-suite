import { NgOptimizedImage } from '@angular/common';
import { ChangeDetectionStrategy, Component } from '@angular/core';
import { RouterLink } from '@angular/router';
import { PROFILE } from '../data/profile';
import { PROFILE_CONSULTING, PROFILE_SERVICES } from '../data/profile-consulting';
import { SITE, whatsappLink } from '../core/site.config';

@Component({
  selector: 'app-profile',
  imports: [NgOptimizedImage, RouterLink],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './profile.html',
})
export class Profile {
  readonly profile = PROFILE;
  readonly consulting = PROFILE_CONSULTING;
  readonly services = PROFILE_SERVICES;
  readonly site = SITE;
  readonly whatsappHref = whatsappLink('Hola, quiero hablar con Francisco.');
  readonly consultingWhatsappHref = whatsappLink(PROFILE_CONSULTING.whatsappText);
}
