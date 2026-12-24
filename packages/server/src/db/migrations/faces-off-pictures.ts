import { exec } from '../../server/platform/db.ts'

export async function facesOffPictures(): Promise<void> {
  await exec(`delete from avatar where platform = 'github' and agent_id in (select id from agent where face not like '{%');
    update agent set face = null where face not like '{%';
    update template set face = null where face not like '{%'`)
}
