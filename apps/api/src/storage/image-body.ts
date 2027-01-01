import type { FastifyInstance, FastifyRequest } from 'fastify';
import { AppError } from '../common/app-error.js';
import { maxImageBytes } from './image.js';

// The routes that take an image body: PUT …/poster, PUT …/photo, and POST …/photos, which adds a show
// photo (docs/architecture/api.md, 이미지).
export function isImageRoute(method: string, url: string | undefined): boolean {
  if (url === undefined) return false;
  if (method === 'PUT') return /^\/studio\/.+\/(poster|photo)$/.test(url);
  return method === 'POST' && url === '/studio/shows/:showId/photos';
}

const bearer = /^Bearer[ \t]+\S+[ \t]*$/i;

// Reads an image/* body as one Buffer, on the image routes only. Everywhere else image/* is refused
// like any other unknown type, so no other route buffers 10 MB. The checks that need no reading come
// first: a request without a session token is 401 and one that says it is too large is 413 before a
// byte is read. The session itself is checked by SessionGuard after the body, as for every route.
export function acceptImageBodies(fastify: FastifyInstance): void {
  fastify.addContentTypeParser(/^image\//, (request: FastifyRequest, payload, done) => {
    if (!isImageRoute(request.method, request.routeOptions.url)) {
      done(Object.assign(new Error('Unsupported Media Type'), { statusCode: 415, code: 'FST_ERR_CTP_INVALID_MEDIA_TYPE' }));
      return;
    }
    if (!bearer.test(request.headers.authorization ?? '')) {
      done(new AppError('UNAUTHENTICATED'));
      return;
    }
    if (Number(request.headers['content-length'] ?? 0) > maxImageBytes) {
      done(new AppError('IMAGE_TOO_LARGE'));
      return;
    }

    const chunks: Buffer[] = [];
    let size = 0;
    const onData = (chunk: Buffer) => {
      size += chunk.length;
      if (size > maxImageBytes) {
        stop();
        done(new AppError('IMAGE_TOO_LARGE'));
        return;
      }
      chunks.push(chunk);
    };
    const onEnd = () => {
      stop();
      done(null, Buffer.concat(chunks, size));
    };
    const onError = (error: Error) => {
      stop();
      done(error);
    };
    const stop = () => {
      payload.removeListener('data', onData);
      payload.removeListener('end', onEnd);
      payload.removeListener('error', onError);
    };
    payload.on('data', onData);
    payload.on('end', onEnd);
    payload.on('error', onError);
  });
}

// The body of an image route as the parser above left it. An empty body, or one sent as JSON or
// another type, is no image. Buffer.isBuffer alone rules out the strings and arrays a JSON body can
// be; the typeof and Array.isArray checks say so in a form code scanning recognizes.
export function uploadedImage(body: unknown): Buffer {
  if (typeof body === 'string' || Array.isArray(body) || !Buffer.isBuffer(body) || body.length === 0) {
    throw new AppError('VALIDATION_FAILED', { errors: [{ field: 'body', message: '이미지 파일을 보내 주세요.' }] });
  }
  return body;
}
