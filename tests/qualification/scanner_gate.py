"""Qualify the packaged scanner with synthetic affected, patched and unsupported local images."""
import argparse
import json
import subprocess
from unittest.mock import patch

from fixture import Fixture, docker
from osv_jobs import ScanFixture, check


def check_failure_cleanup(image, subject):
    class InjectedFailure(AssertionError):
        pass

    observed = {}
    original = ScanFixture.observe

    def fail_on_live_job(fixture, parent, job):
        original(fixture, parent, job)
        observed.update(parent=parent, job=job['Id'], scratch=job['Mounts'][0]['Name'],
                        data=fixture.parents[parent][1])
        raise InjectedFailure('deliberate scanner gate failure after observing a real job')

    try:
        with patch.object(ScanFixture, 'observe', fail_on_live_job):
            check(image, subject, False, cancelled=True)
    except InjectedFailure:
        pass
    else:
        raise AssertionError('The scanner gate did not propagate the injected failure')
    containers = set(docker('ps', '-aq', '--no-trunc').decode().splitlines())
    volumes = set(docker('volume', 'ls', '-q').decode().splitlines())
    assert not {observed['parent'], observed['job']} & containers, 'Observed fixture container survived teardown'
    assert not {observed['data'], observed['scratch']} & volumes, 'Observed fixture volume survived teardown'
    print('Injected failure propagated; verified parent, job, receipt volume and scratch volume absent.', flush=True)


def main(image, failure_cleanup=False):
    with Fixture() as f:
        def subject(name, version=None, padding=False):
            directory = f.path / name
            directory.mkdir()
            (directory / 'Dockerfile').write_text('FROM scratch\nCOPY content/ /\n')
            content = directory / 'content'
            content.mkdir()
            (content / 'fixture.txt').write_text('Docketeer public synthetic scanner qualification')
            if version:
                metadata = content / ('usr/lib/python3.13/site-packages/idna-' + version + '.dist-info')
                metadata.mkdir(parents=True)
                (metadata / 'METADATA').write_text('Metadata-Version: 2.1\nName: idna\nVersion: ' + version + '\n')
            if padding:
                with (content / 'scale').open('wb') as scale:
                    scale.truncate(520 * 1024 * 1024)
            tag = f.prefix + ':' + name
            subprocess.run(['docker','buildx','build','--load','--label',f.label,'-t',tag,str(directory)],check=True)
            record = json.loads(docker('image','inspect',tag))[0]
            def cleanup():
                fresh = json.loads(docker('image','inspect',tag))[0]
                if fresh['Id'] != record['Id'] or fresh['Config']['Labels']['io.docketeer.fixture'] != f.prefix:
                    raise ValueError('Fixture image identity changed')
                docker('image','rm','--no-prune',tag)
            f.callback(cleanup)
            return tag
        affected = subject('affected', '3.6', True)
        if failure_cleanup:
            check_failure_cleanup(image, affected)
            return
        patched = subject('patched', '3.20')
        unsupported = subject('unsupported')
        check(image, affected, True, True, patched, unsupported)
        check(image, subject('small', '3.6'), False, outage=True)


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('image')
    parser.add_argument('--check-failure-cleanup', action='store_true')
    args = parser.parse_args()
    main(args.image, args.check_failure_cleanup)
