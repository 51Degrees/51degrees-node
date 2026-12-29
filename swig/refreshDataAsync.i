/* *********************************************************************
 * This Original Work is copyright of 51 Degrees Mobile Experts Limited.
 * Copyright 2026 51 Degrees Mobile Experts Limited, Davidson House,
 * Forbury Square, Reading, Berkshire, United Kingdom RG1 3EU.
 *
 * This Original Work is licensed under the European Union Public Licence
 * (EUPL) v.1.2 and is subject to its terms as set out below.
 *
 * If a copy of the EUPL was not distributed with this file, You can obtain
 * one at https://opensource.org/licenses/EUPL-1.2.
 *
 * The 'Compatible Licences' set out in the Appendix to the EUPL (as may be
 * amended by the European Commission) shall be deemed incompatible for
 * the purposes of the Work and the provisions of the compatibility
 * clause in Article 5 of the EUPL shall not apply.
 *
 * If using the Work as, or as part of, a network application, by
 * including the attribution notice(s) required under Article 5 of the EUPL
 * in the end user terms of the application under an appropriate heading,
 * such notice(s) shall fulfill the requirements of that article.
 * ********************************************************************* */

/*
 * Adds refreshDataAsync(engine) to a module, which refreshes an engine's data
 * from its original file on a thread of Node's pool and returns a promise.
 * The JavaScript thread goes on processing Flow Data while the new data
 * loads (data-updates.md lines 43 to 45). It is the same for every engine.
 */

/*
 * This goes in the runtime section, so that it comes before the headers of
 * the C++ library. On Windows uv.h includes winsock2.h, which has to come
 * before windows.h, and the library's headers include windows.h.
 */
%runtime %{
#include <uv.h>
%}

%{
/*
 * One refresh. It is created and deleted on the JavaScript thread. The pool's
 * thread uses only the engine and the error.
 */
struct RefreshDataWork {
  uv_work_t request;
  EngineBase *engine;
  bool failed;
  std::string error;
  v8::Isolate *isolate;
  v8::Global<v8::Context> context;
  /* Keeps the engine from being collected while it refreshes. */
  v8::Global<v8::Object> engineObject;
  v8::Global<v8::Promise::Resolver> resolver;
  /* Set if the environment, such as a worker thread, is ending. */
  void (*whenEnded)(void *);
  void *whenEndedArgument;
  node::AsyncCleanupHookHandle cleanupHook;
};

/* Waits for the refresh where the environment ends before it does. */
static void RefreshDataEnvironmentEnding(
    void *argument, void (*whenEnded)(void *), void *whenEndedArgument) {
  RefreshDataWork *work = static_cast<RefreshDataWork *>(argument);
  work->whenEnded = whenEnded;
  work->whenEndedArgument = whenEndedArgument;
}

/* Runs on a thread of the pool, where nothing of V8 can be used. */
static void RefreshDataExecute(uv_work_t *request) {
  RefreshDataWork *work = static_cast<RefreshDataWork *>(request->data);
  try {
    work->engine->refreshData();
  } catch (const std::exception &e) {
    work->failed = true;
    work->error = e.what();
  } catch (...) {
    work->failed = true;
    work->error = "Unknown exception";
  }
}

/* Runs on the JavaScript thread once the refresh has ended. */
static void RefreshDataComplete(uv_work_t *request, int status) {
  std::unique_ptr<RefreshDataWork> work(
    static_cast<RefreshDataWork *>(request->data));
  if (work->whenEnded != nullptr) {
    /* No JavaScript can run, so nothing is told how the refresh ended. */
    void (*whenEnded)(void *) = work->whenEnded;
    void *whenEndedArgument = work->whenEndedArgument;
    work.reset();
    whenEnded(whenEndedArgument);
    return;
  }

  /* Deleting the handle doesn't remove the hook. */
  node::RemoveEnvironmentCleanupHook(std::move(work->cleanupHook));

  v8::Isolate *isolate = work->isolate;
  v8::HandleScope handleScope(isolate);
  v8::Local<v8::Context> context = work->context.Get(isolate);
  v8::Context::Scope contextScope(context);
  /* The promise's callbacks run as this scope ends. */
  node::CallbackScope callbackScope(
    isolate, work->engineObject.Get(isolate), node::async_context{0, 0});
  v8::Local<v8::Promise::Resolver> resolver = work->resolver.Get(isolate);
  if (status != 0 && work->failed == false) {
    work->failed = true;
    work->error = uv_strerror(status);
  }
  if (work->failed) {
    v8::Local<v8::String> message;
    if (v8::String::NewFromUtf8(isolate, work->error.c_str(),
      v8::NewStringType::kNormal).ToLocal(&message) == false) {
      message = v8::String::Empty(isolate);
    }
    resolver->Reject(context, v8::Exception::Error(message)).FromMaybe(false);
  } else {
    resolver->Resolve(context, v8::Undefined(isolate)).FromMaybe(false);
  }
}
%}

%native(refreshDataAsync) void RefreshDataAsync(EngineBase *engine);
%{
static SwigV8ReturnValue RefreshDataAsync(const SwigV8Arguments &args) {
  SWIGV8_HANDLESCOPE();

  v8::Isolate *isolate = args.GetIsolate();
  v8::Local<v8::Context> context = isolate->GetCurrentContext();
  v8::Local<v8::Promise::Resolver> resolver;
  std::unique_ptr<RefreshDataWork> work;
  void *engine = nullptr;

  if (args.Length() != 1) SWIG_exception_fail(SWIG_ERROR, "Illegal number of arguments for refreshDataAsync.");
  if (!SWIG_IsOK(SWIG_ConvertPtr(args[0], &engine, SWIGTYPE_p_EngineBase, 0)) || engine == nullptr) {
    SWIG_exception_fail(SWIG_TypeError, "in method 'refreshDataAsync', argument 1 of type 'EngineBase *'");
  }
  if (v8::Promise::Resolver::New(context).ToLocal(&resolver) == false) goto fail;

  work.reset(new RefreshDataWork());
  work->request.data = work.get();
  work->engine = static_cast<EngineBase *>(engine);
  work->isolate = isolate;
  work->context.Reset(isolate, context);
  work->engineObject.Reset(isolate, args[0].As<v8::Object>());
  work->resolver.Reset(isolate, resolver);
  if (uv_queue_work(node::GetCurrentEventLoop(isolate), &work->request,
    RefreshDataExecute, RefreshDataComplete) != 0) {
    SWIG_exception_fail(SWIG_RuntimeError, "The refresh could not be started.");
  }
  work->cleanupHook = node::AddEnvironmentCleanupHook(
    isolate, RefreshDataEnvironmentEnding, work.get());
  /* RefreshDataComplete deletes it. */
  work.release();
  SWIGV8_RETURN(resolver->GetPromise());

  goto fail;
fail:
  SWIGV8_RETURN(SWIGV8_UNDEFINED());
}
%}
