/* -----------------------------------------------------------------------------
 * SWIG 4.5.0's javascriptinit.swg for V8, without SWIG_V8_SetModule and
 * SWIG_V8_GetModule, so a module does not share its types with another, and
 * with a lock, so two threads can load a module at the same time. The module
 * is defined with NODE_MODULE_INITIALIZER.
 * ----------------------------------------------------------------------------- */

%insert(header) %{
#include <assert.h>
%}

%insert(init) %{

/* Each module keeps its types to itself. SWIG would otherwise share them with
 * any other SWIG module in the process, such as another engine's or another
 * version of this one, and use that module's base class code on this module's
 * objects. The two can be built from different versions of the C++ library,
 * whose classes differ in size and layout. */
#define SWIG_GetModule(clientdata)                (static_cast<void>(clientdata), static_cast<swig_module_info *>(0))
#define SWIG_SetModule(clientdata, pointer)       (static_cast<void>(clientdata), static_cast<void>(pointer))
#define SWIG_INIT_CLIENT_DATA_TYPE                v8::Local<v8::Context>

%}

%insert(init) "swiginit.swg"

// Open the initializer function definition here

%fragment ("js_initializer_define", "templates") %{
#define SWIGV8_INIT $jsname_initialize
%}

%insert(init) %{
#if !defined(NODE_MODULE_VERSION) || (NODE_MODULE_VERSION < 12)
// Note: 'extern "C"'' disables name mangling which makes it easier to load the symbol manually
extern "C" void SWIGV8_INIT (SWIGV8_OBJECT exports_obj)
#elif (NODE_MODULE_VERSION < 64)
void SWIGV8_INIT (SWIGV8_OBJECT exports_obj, SWIGV8_VALUE /*module*/, void*)
#else
void SWIGV8_INIT (SWIGV8_OBJECT exports_obj, SWIGV8_VALUE /*module*/, v8::Local<v8::Context> context, void*)
#endif
{
#if !defined(NODE_MODULE_VERSION) || NODE_MODULE_VERSION < 64
  v8::Local<v8::Context> context = SWIGV8_CURRENT_CONTEXT();
#endif

  /* The table of types is the process's, and the first load fills it in. */
  static std::mutex loading;
  std::lock_guard<std::mutex> lock(loading);

  SWIG_InitializeModule(context);
%}


/* -----------------------------------------------------------------------------
 * js_initializer:  template for the module initializer function
 *   - $jsname:                   module name
 *   - $jsv8nspaces:              part with code creating namespace objects
 *   - $jsv8classtemplates:       part with code creating class templates
 *   - $jsv8wrappers:             part with code that registers wrapper functions
 *   - $jsv8inheritance:          part with inherit statements
 *   - $jsv8classinstances:       part with code creating class objects
 *   - $jsv8staticwrappers:       part with code adding static functions to class objects
 *   - $jsv8registerclasses:      part with code that registers class objects in namespaces
 *   - $jsv8registernspaces:      part with code that registers namespaces in parent namespaces
 * ----------------------------------------------------------------------------- */
%fragment("js_initializer", "templates")
%{
  // a class template for creating proxies of undefined types
  SWIGV8_SET_CLASS_TEMPL(SWIGV8_SWIGTYPE_Proxy_class_templ, SWIGV8_CreateClassTemplate("SwigProxy"));

  /* create objects for namespaces */
  $jsv8nspaces

  /* create class templates */
  $jsv8classtemplates

  /* register wrapper functions */
  $jsv8wrappers

  /* setup inheritances */
  $jsv8inheritance

  /* class instances */
  $jsv8classinstances

  /* add static class functions and variables */
  $jsv8staticwrappers

  /* register classes */
  $jsv8registerclasses

  /* create and register namespace objects */
  $jsv8registernspaces
}

#if defined(BUILDING_NODE_EXTENSION)
#if (NODE_MODULE_VERSION < 64)
NODE_MODULE($jsname, $jsname_initialize)
#else
/* Node finds this function by its name, so a thread can load the module after
 * every thread that used it has ended. NODE_MODULE_INIT would register it as
 * well, with a cast to another function type that newer Clang warns about. */
extern "C" NODE_MODULE_EXPORT void NODE_MODULE_INITIALIZER(
    v8::Local<v8::Object> exports,
    v8::Local<v8::Value> module,
    v8::Local<v8::Context> context) {
  $jsname_initialize(exports, module, context, 0);
}
#endif
#endif
%}
